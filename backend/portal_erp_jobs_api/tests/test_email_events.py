import os, tempfile, unittest, uuid
from datetime import datetime, timedelta
from unittest.mock import patch

fd, database_path = tempfile.mkstemp(prefix='jobs-email-events-', suffix='.db')
os.close(fd)
os.environ['PYTHON_DOTENV_DISABLED'] = '1'
os.environ['SECRET_KEY'] = 'email-events-tests-secret-key-only-at-least-32'
os.environ['JWT_SECRET_KEY'] = 'email-events-tests-jwt-key-only-at-least-32'
os.environ['DATABASE_URL'] = 'sqlite:///' + database_path
os.environ['FLASK_ENV'] = 'testing'
os.environ['IMPORT_PREVIEW_AGENT_TOKEN_SHA256'] = ''
os.environ['ALLOW_ADMIN_SETUP'] = 'false'

from flask_jwt_extended import create_access_token
from src.main import app
from src.config import db
from src.models import (Admin, AdminSite, AdminRole, User, Site, SiteDomain, SessionFamily, Company, CompanySite,
                        Job, EmailOutbox, EmailRule, EmailTemplate, EmailTemplateVersion)
from src.models.company_user import CompanyUser
from src.services import email_events as ev
from src.services import email as mail

HOST = 'jobs-br.invalid'
GOOD = {'subject': 'Nova candidatura para {{vaga_titulo}}',
        'html_body': '<p>Olá {{responsavel_nome}}, há uma candidatura para <b>{{vaga_titulo}}</b> em {{empresa_nome}}.</p><p><a href="{{painel_url}}">Abrir</a></p>',
        'text_body': 'Olá {{responsavel_nome}}, nova candidatura para {{vaga_titulo}} ({{data_candidatura}}). {{painel_url}}'}


class EmailEventsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app.config.update(TESTING=True)
        cls.client = app.test_client()

    @classmethod
    def tearDownClass(cls):
        with app.app_context():
            db.session.remove(); db.drop_all(); db.engine.dispose()
        os.unlink(database_path)

    def setUp(self):
        app.config['EMAIL_EVENTS_ENABLED'] = True
        with app.app_context():
            db.drop_all(); db.create_all()
            self.site_ids = {}
            for code, host in (('BR', HOST), ('MX', 'jobs-mx.invalid')):
                site = Site(code=code, name=code, country_code=code, default_locale='pt-BR', currency_code='BRL',
                            timezone='America/Sao_Paulo', is_active=True,
                            canonical_origin='https://jobs.portalerp.com' if code == 'BR' else None)
                if code == 'BR':
                    site.domains.append(SiteDomain(hostname='jobs.portalerp.com', is_active=True, is_primary=True, url_prefix='/br'))
                    site.domains.append(SiteDomain(hostname=host, is_active=True, is_primary=False))
                else:
                    site.domains.append(SiteDomain(hostname=host, is_active=True, is_primary=True))
                db.session.add(site); db.session.flush(); self.site_ids[code] = site.id
            self.users = {}
            for name, kind, role in (('admin', 'admin', AdminRole.SUPER_ADMIN), ('mod', 'admin', AdminRole.MODERATOR),
                                     ('owner', 'company', None), ('hr', 'company', None), ('shell', 'company', None),
                                     ('cand', 'candidate', None)):
                email = name + '@sem-login.jobs.invalid' if name == 'shell' else name + '@example.invalid'
                user = User(email=email, user_type=kind, is_active=True, password_hash=None if name == 'shell' else 'x')
                db.session.add(user); db.session.flush(); self.users[name] = user.id
                if kind == 'admin':
                    admin = Admin(user_id=user.id, name=name, role=role, is_platform_admin=name == 'admin')
                    db.session.add(admin); db.session.flush()
                    db.session.add(AdminSite(admin_id=admin.id, site_id=self.site_ids['BR'], is_active=True))
            self.companies = {}
            for key in ('owner', 'shell'):
                c = Company(user_id=self.users[key], company_name='Casa ' + key, cnpj={'owner': '11.222.333/0001-81', 'shell': '99.888.777/0001-00'}[key])
                db.session.add(c); db.session.flush(); self.companies[key] = c.id
                db.session.add(CompanySite(company_id=c.id, site_id=self.site_ids['BR'], status='approved', public_profile_slug='casa-' + key))
                db.session.add(CompanyUser(company_id=c.id, user_id=self.users[key], role='owner', name='Dona ' + key, is_active=True, invitation_accepted=True))
            db.session.add(CompanyUser(company_id=self.companies['owner'], user_id=self.users['hr'], role='hr', name='Rita RH', is_active=True, invitation_accepted=True))
            db.session.flush()
            self.jobs = {}
            for key, comp in (('owner', 'owner'), ('shell', 'shell')):
                j = Job(company_id=self.companies[comp], site_id=self.site_ids['BR'], title='Dev <b>' + key, description='x',
                        status='active', is_active=True)
                db.session.add(j); db.session.flush(); self.jobs[key] = j.id
            db.session.commit()
        self.headers = self.token('admin')

    def token(self, name):
        with app.app_context():
            user = db.session.get(User, self.users[name]); fam = str(uuid.uuid4())
            payload = {'family_id': fam, 'site_id': self.site_ids['BR'], 'site_code': 'BR', 'user_type': user.user_type}
            db.session.add(SessionFamily(user_id=user.id, site_id=self.site_ids['BR'], family_id=fam,
                                         current_refresh_jti=str(uuid.uuid4()), expires_at=datetime.utcnow() + timedelta(days=1)))
            db.session.commit()
            tok = create_access_token(identity=str(user.id), additional_claims=payload, expires_delta=timedelta(minutes=10))
        return {'Host': HOST, 'Authorization': 'Bearer ' + tok}

    def api(self, method, path, body=None, headers=None):
        return getattr(self.client, method)('/api/admin/emails' + path, headers=headers or self.headers, json=body)

    def put_tpl(self, body, headers=None, loc='pt-BR'):
        cur = [t for t in self.api('get', '/templates').get_json()['templates'] if t['locale'] == loc]
        rev = cur[0]['revision'] if cur else 0
        return self.api('put', '/templates/application.created.company/' + loc, dict(body, expected_revision=rev), headers=headers)
    def pub(self, t):
        return self.api('post', f"/templates/{t['id']}/publish", {'expected_revision': t['revision'], 'version_id': t['draft']['id']})
    def publish(self, body=GOOD):
        r = self.put_tpl(body); self.assertEqual(r.status_code, 200, r.get_json())
        t = r.get_json()['template']
        r = self.pub(t); self.assertEqual(r.status_code, 200, r.get_json())
        return t['id']
    def _cs(self, cid):
        from src.models.candidate import CandidateSite
        if not CandidateSite.query.filter_by(candidate_id=cid, site_id=self.site_ids['BR']).first():
            db.session.add(CandidateSite(candidate_id=cid, site_id=self.site_ids['BR'])); db.session.flush()

    def make_application(self, job_key='owner'):
        from src.models.application import Application
        from src.models.candidate import Candidate
        with app.app_context():
            n = Candidate.query.count() + 1
            u = User(email='cand%d@example.invalid' % n, user_type='candidate', is_active=True, password_hash='x')
            db.session.add(u); db.session.flush()
            cand = Candidate(user_id=u.id, first_name='C', last_name='D'); db.session.add(cand); db.session.flush()
            self._cs(cand.id)
            a = Application(job_id=self.jobs[job_key], candidate_id=cand.id, site_id=self.site_ids['BR'], status='applied')
            db.session.add(a); db.session.commit()
            return a.id

    def notify(self, app_id):
        from src.models.application import Application
        with app.app_context():
            if not EmailOutbox.query.filter_by(application_id=app_id).first():
                ev.enqueue_application_created(db.session.get(Application, app_id)); db.session.commit()
            return ev.process_pending()

    def outbox(self):
        with app.app_context():
            return [(r.status, r.detail, r.recipient_masked) for r in EmailOutbox.query.order_by(EmailOutbox.id)]

    # --- Admin API ---
    def test_requires_permission_and_site(self):
        self.assertEqual(self.api('get', '/templates', headers=self.token('mod')).status_code, 403)
        self.assertEqual(self.client.get('/api/admin/emails/templates', headers={'Host': HOST}).status_code, 401)
        self.assertEqual(self.client.get('/api/admin/emails/templates', headers={'Host': 'jobs-mx.invalid', 'Authorization': self.headers['Authorization']}).status_code, 403)

    def test_validation_rejects_unsafe_and_unknown(self):
        bad = dict(GOOD, html_body='<script>x</script>{{responsavel_nome}}')
        self.assertEqual(self.put_tpl(bad).status_code, 422)
        bad = dict(GOOD, subject='Oi {{nome_candidato}}')
        r = self.put_tpl(bad)
        self.assertEqual(r.status_code, 422); self.assertEqual(r.get_json()['problems'][0]['code'], 'unknown_variable')
        bad = dict(GOOD, text_body='x {{vaga_titulo')
        self.assertEqual(self.put_tpl(bad).status_code, 422)
        bad = dict(GOOD, subject='a\nb')
        self.assertEqual(self.put_tpl(bad).status_code, 422)
        self.assertEqual(self.api('put', '/templates/outro.evento/pt-BR', dict(GOOD, expected_revision=0)).status_code, 400)
        self.assertEqual(self.api('put', '/templates/application.created.company/fr-FR', dict(GOOD, expected_revision=0)).status_code, 400)

    def test_versions_are_immutable_and_publish_archives_previous(self):
        tid = self.publish()
        t2 = self.put_tpl(dict(GOOD, subject='Outro {{vaga_titulo}}')).get_json()['template']
        v = self.api('get', f'/templates/{tid}/versions').get_json()['versions']
        self.assertEqual([(x['version_no'], x['status']) for x in v], [(2, 'draft'), (1, 'published')])
        self.pub(t2)
        v = self.api('get', f'/templates/{tid}/versions').get_json()['versions']
        self.assertEqual([(x['version_no'], x['status']) for x in v], [(2, 'published'), (1, 'archived')])
        self.assertIn('Nova candidatura', v[1]['subject'])

    def test_preview_is_fictitious_and_escaped(self):
        r = self.put_tpl(GOOD)
        tid = r.get_json()['template']['id']
        p = self.api('post', f'/templates/{tid}/preview').get_json()
        self.assertEqual(p['notice'], 'preview_fictitious_no_email_sent'); self.assertIn('Ana Souza', p['html'])
        self.assertEqual(self.outbox(), [])

    def test_rule_needs_published_template_and_defaults_off(self):
        self.assertFalse(self.api('get', '/rules').get_json()['rules'][0]['is_enabled'])
        r = self.api('put', '/rules/application.created.company', {'is_enabled': True})
        self.assertEqual((r.status_code, r.get_json()['code']), (409, 'no_published_template'))
        self.publish()
        self.assertEqual(self.api('put', '/rules/application.created.company', {'is_enabled': True}).status_code, 200)
        self.assertEqual(self.api('put', '/rules/application.created.company', {'is_enabled': 'yes'}).status_code, 400)

    # --- sending flow ---
    def enable(self):
        self.publish(); self.api('put', '/rules/application.created.company', {'is_enabled': True})

    def test_disabled_gate_and_rule_send_nothing(self):
        aid = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            app.config['EMAIL_EVENTS_ENABLED'] = False; self.enable(); self.assertEqual(self.notify(aid), 0)
            app.config['EMAIL_EVENTS_ENABLED'] = True
            self.api('put', '/rules/application.created.company', {'is_enabled': False}); self.assertEqual(self.notify(aid), 0)
            send.assert_not_called()
        self.assertEqual([r[0] for r in self.outbox()], ['skipped'])  # terminal, never a backlog

    def test_recipient_order_and_single_send(self):
        self.enable(); aid = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(aid)
            self.assertEqual(send.call_count, 1)
            kw = send.call_args.kwargs
            self.assertEqual(kw['recipient'], 'owner@example.invalid')  # account owner fallback
            self.assertIn('Dev &lt;b&gt;owner', kw['html']); self.assertNotIn('<b>owner', kw['html'])  # escaped
            self.assertNotIn('{{', kw['html'] + kw['text'] + kw['subject'])
            self.notify(aid); self.assertEqual(send.call_count, 1)  # idempotent
        self.assertEqual(self.outbox()[0][:2], ('accepted', 'account_owner'))
        # job responsible wins over company contact and owner
        with app.app_context():
            member = CompanyUser.query.filter_by(user_id=self.users['hr']).one()
            Job.query.get(self.jobs['owner']).responsible_company_user_id = member.id
            CompanySite.query.filter_by(company_id=self.companies['owner']).one().application_contact_email = 'contato@example.invalid'
            db.session.commit()
        a2 = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(a2); self.assertEqual(send.call_args.kwargs['recipient'], 'hr@example.invalid')
        # inactive responsible -> company contact
        with app.app_context():
            CompanyUser.query.filter_by(user_id=self.users['hr']).one().is_active = False; db.session.commit()
        a3 = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(a3); self.assertEqual(send.call_args.kwargs['recipient'], 'contato@example.invalid')

    def test_shell_company_has_no_recipient_and_no_send(self):
        self.enable(); aid = self.make_application('shell')
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(aid); send.assert_not_called()
        self.assertEqual(self.outbox()[0][0], 'no_recipient')
        r = self.api('get', '/jobs-without-recipient').get_json()
        self.assertEqual([i['job_id'] for i in r['items']], [self.jobs['shell']])

    def test_responsible_from_other_company_is_ignored(self):
        self.enable()
        with app.app_context():
            other = CompanyUser.query.filter_by(company_id=self.companies['owner'], user_id=self.users['hr']).one()
            Job.query.get(self.jobs['shell']).responsible_company_user_id = other.id; db.session.commit()
        aid = self.make_application('shell')
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(aid); send.assert_not_called()

    def test_failures_are_recorded_never_raised_and_not_retried(self):
        self.enable(); a1 = self.make_application()
        with patch.object(mail, 'send_transactional_email', side_effect=mail.EmailAcceptanceUnknown('?')) as send:
            self.notify(a1); self.notify(a1); self.assertEqual(send.call_count, 1)
        self.assertEqual(self.outbox()[0][0], 'unknown')
        with app.app_context():
            from src.models.application import Application
            a = Application.query.get(a1); self.assertIsNotNone(a)  # application untouched
        a2 = self.make_application_second()
        with patch.object(mail, 'send_transactional_email', side_effect=RuntimeError('boom')):
            self.notify(a2)
        self.assertEqual(self.outbox()[1][0], 'unknown')  # unexpected provider error is ambiguous, not retried

    def make_application_second(self):
        return self.make_application()

    def test_no_template_is_recorded_without_send(self):
        with app.app_context():
            db.session.add(EmailRule(site_id=self.site_ids['BR'], event_key=ev.APPLICATION_CREATED, is_enabled=True)); db.session.commit()
        aid = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(aid); send.assert_not_called()
        self.assertEqual(self.outbox()[0][0], 'no_template')

    def test_history_is_site_scoped_and_hides_bodies(self):
        self.enable(); aid = self.make_application()
        with patch.object(mail, 'send_transactional_email'):
            self.notify(aid)
        d = self.api('get', '/history').get_json()
        self.assertEqual(d['total'], 1); self.assertEqual(d['status_counts'], {'accepted': 1})
        self.assertNotIn('html', str(d)); self.assertTrue(d['items'][0]['recipient'].startswith('o***@'))

    def test_admin_company_contact_validation(self):
        base = '/api/admin/companies/%d' % self.companies['shell']
        h = self.headers
        for bad in ('x', 'a@b', 'x@sem-login.jobs.invalid'):
            r = self.client.put(base, headers=h, json={'application_contact_email': bad}); self.assertEqual(r.status_code, 400, bad)
        r = self.client.put(base, headers=h, json={'application_contact_email': 'rh@casa.example'})
        self.assertEqual(r.status_code, 200, r.get_json())
        with app.app_context():
            self.assertEqual(CompanySite.query.filter_by(company_id=self.companies['shell']).one().application_contact_email, 'rh@casa.example')
        d = self.client.get(base, headers=h).get_json()
        self.assertEqual(d['company']['application_contact_email'], 'rh@casa.example')

    def test_job_responsible_validation_and_payload(self):
        with app.app_context():
            hr = CompanyUser.query.filter_by(user_id=self.users['hr']).one().id
            other = CompanyUser.query.filter_by(company_id=self.companies['shell']).one().id
        url = '/api/admin/jobs/%d' % self.jobs['owner']
        self.assertEqual(self.client.put(url, headers=self.headers, json={'responsible_company_user_id': other}).status_code, 400)
        self.assertEqual(self.client.put(url, headers=self.headers, json={'responsible_company_user_id': True}).status_code, 400)
        r = self.client.put(url, headers=self.headers, json={'responsible_company_user_id': hr}); self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(r.get_json()['job']['responsible_company_user_id'], hr)
        self.assertEqual(self.client.get(url, headers=self.headers).get_json()['responsible_name'], 'Rita RH')
        r = self.client.put(url, headers=self.headers, json={'responsible_company_user_id': None}); self.assertEqual(r.status_code, 200)
        self.assertIsNone(self.client.get(url, headers=self.headers).get_json()['responsible_company_user_id'])
        r = self.api('get', '/companies/%d/responsibles' % self.companies['owner']).get_json()
        self.assertEqual(sorted(i['role'] for i in r['items']), ['hr', 'owner']); self.assertNotIn('owner@example.invalid', str(r))
        self.assertEqual(self.api('get', '/companies/%d/responsibles' % self.companies['shell']).get_json()['items'], [])

    def test_default_texts_are_valid_for_every_locale_and_capability(self):
        cat = self.api('get', '/catalog').get_json()
        d = cat['events'][0]['defaults']
        self.assertEqual(sorted(d), ['en-US', 'es-ES', 'es-MX', 'pt-BR'])
        for loc, t in d.items():
            self.assertEqual(ev.validate_content(ev.APPLICATION_CREATED, t['subject'], t['html_body'], t['text_body']), [], loc)
        self.assertTrue(self.client.get('/api/admin/access-capabilities', headers=self.headers).get_json()['can_manage_emails'])
        self.assertFalse(self.client.get('/api/admin/access-capabilities', headers=self.token('mod')).get_json()['can_manage_emails'])


    # --- security review fixes ---
    def test_html_allowlist_blocks_obfuscated_and_external(self):
        for html in ('<a href="jav&#97;script:alert(1)">x</a>', '<a href="https://evil.example">x</a>', '<img src="https://t.example/p.png">',
                     '<a href="{{painel_url}}" onclick="x">x</a>', '<a href="{{empresa_nome}}">x</a>', '<p style="x">a</p>',
                     '<!-- c --><p>a</p>', '<p>a', '<table><tr><td>a</td></tr></table>', '<a href="{{painel_url}}x">x</a>'):
            r = self.put_tpl(dict(GOOD, html_body=html))
            self.assertEqual(r.status_code, 422, html)
        self.assertEqual(self.put_tpl(GOOD).status_code, 200)
    def test_contact_must_be_exactly_one_mailbox(self):
        base = '/api/admin/companies/%d' % self.companies['shell']
        for bad in ('a@b.com, c@d.com', 'a@b.com;c@d.com', 'Fulano <a@b.com>', '<a@b.com>', ' a@b.com', 'a@b.com\n'):
            self.assertEqual(self.client.put(base, headers=self.headers, json={'application_contact_email': bad}).status_code, 400, repr(bad))
    def test_capabilities_are_separate(self):
        with app.app_context():
            adm = Admin.query.filter_by(name='mod').one(); adm.permissions = {'manage_emails': True}; db.session.commit()
        h = self.token('mod')
        self.assertEqual(self.api('get', '/templates', headers=h).status_code, 200)
        self.assertEqual(self.api('put', '/templates/application.created.company/pt-BR', dict(GOOD, expected_revision=0), headers=h).status_code, 403)
        self.assertEqual(self.api('put', '/rules/application.created.company', {'is_enabled': False}, headers=h).status_code, 403)
        self.assertEqual(self.api('post', '/templates/1/publish', {'version_id': 1}, headers=h).status_code, 403)
    def test_ineligible_recipients_get_nothing(self):
        self.enable()
        cases = []
        with app.app_context():
            # owner link not accepted / account not company type / hr pending invite
            link = CompanyUser.query.filter_by(user_id=self.users['owner']).one(); link.invitation_accepted = False; db.session.commit()
        a = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(a); send.assert_not_called()
        self.assertEqual(self.outbox()[-1][0], 'no_recipient')
        with app.app_context():
            link = CompanyUser.query.filter_by(user_id=self.users['owner']).one(); link.invitation_accepted = True
            User.query.get(self.users['owner']).user_type = 'candidate'; db.session.commit()
        a = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(a); send.assert_not_called()
        with app.app_context():
            User.query.get(self.users['owner']).user_type = 'company'
            # account owner divergence: Company.user_id points to a user that is only an hr link -> nobody
            Company.query.get(self.companies['owner']).user_id = self.users['hr']; db.session.commit()
        a = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(a); send.assert_not_called()
        with app.app_context():
            Company.query.get(self.companies['owner']).user_id = self.users['owner']
            hr = CompanyUser.query.filter_by(user_id=self.users['hr']).one(); hr.invitation_accepted = False
            Job.query.get(self.jobs['owner']).responsible_company_user_id = hr.id; db.session.commit()
            self.assertEqual([m['role'] for m in ev.eligible_responsibles(self.companies['owner'])], ['owner'])
        a = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(a); self.assertEqual(send.call_args.kwargs['recipient'], 'owner@example.invalid')  # falls back, never to pending hr
    def test_non_allowlisted_site_cannot_run(self):
        with app.app_context():
            site = db.session.get(Site, self.site_ids['MX']); site.default_locale = 'es-MX'; db.session.commit()
        mx = {'Host': 'jobs-mx.invalid'}
        self.assertFalse(ev.site_allowed(db.session.get(Site, self.site_ids['MX'])) if False else False)
        with app.app_context():
            self.assertFalse(ev.site_allowed(db.session.get(Site, self.site_ids['MX'])))
            self.assertTrue(ev.site_allowed(db.session.get(Site, self.site_ids['BR'])))
    def test_link_is_trusted_and_date_uses_site_timezone(self):
        self.enable(); a = self.make_application()
        with patch.object(mail, 'send_transactional_email') as send:
            self.notify(a)
            self.assertIn('href="https://jobs.portalerp.com/br/empresa/dashboard"', send.call_args.kwargs['html'])
        with app.app_context():
            self.assertEqual(ev.format_date(datetime(2026, 11, 25, 2, 30), 'America/Sao_Paulo', 'pt-BR'), '24/11/2026 23:30')
            self.assertEqual(ev.format_date(datetime(2026, 11, 25, 15, 30), 'America/Sao_Paulo', 'en-US'), '11/25/2026 12:30 PM')
    def test_apply_rejects_inactive_or_expired_job_and_duplicate(self):
        with app.app_context():
            Job.query.get(self.jobs['owner']).expires_at = datetime.utcnow() - timedelta(days=1); db.session.commit()
        from src.models.candidate import Candidate
        with app.app_context():
            u = User(email='c9@example.invalid', user_type='candidate', is_active=True, password_hash='x'); db.session.add(u); db.session.flush()
            c = Candidate(user_id=u.id, first_name='A', last_name='B'); db.session.add(c); db.session.flush(); self._cs(c.id); db.session.commit()
            uid = u.id
        with app.app_context():
            user = db.session.get(User, uid); fam = str(uuid.uuid4())
            db.session.add(SessionFamily(user_id=uid, site_id=self.site_ids['BR'], family_id=fam, current_refresh_jti=str(uuid.uuid4()),
                                         expires_at=datetime.utcnow() + timedelta(days=1))); db.session.commit()
            tok = create_access_token(identity=str(uid), additional_claims={'family_id': fam, 'site_id': self.site_ids['BR'], 'site_code': 'BR', 'user_type': 'candidate'}, expires_delta=timedelta(minutes=5))
        h = {'Host': HOST, 'Authorization': 'Bearer ' + tok}
        r = self.client.post('/api/applications/', headers=h, json={'job_id': self.jobs['owner']}); self.assertEqual(r.status_code, 404)
        with app.app_context():
            Job.query.get(self.jobs['owner']).expires_at = None; db.session.commit()
        r = self.client.post('/api/applications/', headers=h, json={'job_id': self.jobs['owner']}); self.assertEqual(r.status_code, 201, r.get_json())
        r = self.client.post('/api/applications/', headers=h, json={'job_id': self.jobs['owner']}); self.assertEqual(r.status_code, 409)
if __name__ == '__main__':
    unittest.main()
