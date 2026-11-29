"""Stage 2 execution tests. Run alone (private tempfile SQLite, synthetic data only)."""
import json
import os
import sqlite3
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta
from unittest.mock import patch

fd, database_path = tempfile.mkstemp(prefix='jobs-import-exec-', suffix='.db')
os.close(fd)
os.environ['PYTHON_DOTENV_DISABLED'] = '1'
os.environ['SECRET_KEY'] = 'imports-exec-tests-secret-key-only-at-least-32'
os.environ['JWT_SECRET_KEY'] = 'imports-exec-tests-jwt-key-only-at-least-32'
os.environ['DATABASE_URL'] = 'sqlite:///' + database_path
os.environ['FLASK_ENV'] = 'testing'
os.environ['IMPORT_PREVIEW_AGENT_TOKEN_SHA256'] = ''
os.environ['ALLOW_ADMIN_SETUP'] = 'false'

import hashlib
from flask_jwt_extended import create_access_token

from src.main import app
from src.config import db
from src.models import (Admin, AdminAuditEvent, AdminRole, AdminSite, Company, CompanySite, ImportBatch,
                        ImportJobSource, Job, SessionFamily, Site, SiteDomain, User)
from src.routes.admin_imports import import_rate_limiter

HOST = 'jobs-br.invalid'
BASE = '/api/admin/importacoes'
AGENT = 'jip_' + 'synthetic-testing-only-not-production' * 2
CNPJ_A = '11.222.333/0001-81'
CNPJ_B = '11.444.777/0001-61'


def vaga(**over):
    base = {'titulo': 'Analista de Suporte', 'empresa': 'Empresa A', 'cidade': 'Salvador', 'uf': 'BA',
            'senioridade': 'pleno', 'modalidade': 'remote', 'contrato': 'clt',
            'descricao': 'Descrição completa da vaga.', 'requisitos': 'Suporte', 'beneficios': 'VR',
            'fonte': 'gupy', 'id_fonte': '1001'}
    base.update(over)
    return {k: v for k, v in base.items() if v is not None}


def documento(*empresas):
    return json.dumps({'empresas': list(empresas)}).encode()


def empresa(vagas, **cadastro):
    data = {'nome_fantasia': 'Empresa A', 'cnpj': CNPJ_A, 'slug': 'empresa-a'}
    data.update(cadastro)
    return {'cadastro': {k: v for k, v in data.items() if v is not None}, 'vagas': vagas}


class ImportExecutionTests(unittest.TestCase):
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
        import_rate_limiter.clear()
        app.config.update(IMPORT_PREVIEW_AGENT_TOKEN_SHA256='', IMPORT_PREVIEW_REQUEST_RATE_LIMIT=1000,
                          IMPORT_PREVIEW_UPLOAD_RATE_LIMIT=1000, IMPORT_EXECUTION_RATE_LIMIT=1000,
                          IMPORT_EXECUTION_ENABLED=True, IMPORT_EXECUTION_MAX_JOBS=200)
        with app.app_context():
            db.drop_all(); db.create_all()
            self.site_ids = {}
            for code, host in (('BR', HOST), ('MX', 'jobs-mx.invalid')):
                site = Site(code=code, name='Brasil' if code == 'BR' else code, country_code=code,
                            default_locale='pt-BR', currency_code='BRL', timezone='America/Sao_Paulo', is_active=True)
                site.domains.append(SiteDomain(hostname=host, is_active=True, is_primary=True))
                db.session.add(site); db.session.flush(); self.site_ids[code] = site.id
            self.users = {}
            for name, kind, platform, role in (
                ('platform', 'admin', True, AdminRole.SUPER_ADMIN), ('regional', 'admin', False, AdminRole.SUPER_ADMIN),
                ('ca', 'company', False, None), ('cb', 'company', False, None), ('cc', 'company', False, None),
            ):
                user = User(email=name + '@example.invalid', user_type=kind, is_active=True, password_hash='x')
                db.session.add(user); db.session.flush(); self.users[name] = user.id
                if kind == 'admin':
                    admin = Admin(user_id=user.id, name=name, role=role, is_platform_admin=platform)
                    db.session.add(admin); db.session.flush()
                    db.session.add(AdminSite(admin_id=admin.id, site_id=self.site_ids['BR'], is_active=True))
            self.company = {}
            for key, user, name, cnpj, slug, status in (
                ('a', 'ca', 'Empresa A', CNPJ_A, 'empresa-a', 'approved'),
                ('b', 'cb', 'Empresa B', CNPJ_B, 'empresa-b', 'approved'),
                ('c', 'cc', 'Empresa C', '04.252.011/0001-10', 'empresa-c', 'pending'),
            ):
                company = Company(user_id=self.users[user], company_name=name, cnpj=cnpj)
                db.session.add(company); db.session.flush(); self.company[key] = company.id
                db.session.add(CompanySite(company_id=company.id, site_id=self.site_ids['BR'],
                                           public_profile_slug=slug, status=status, max_active_jobs=1))
            db.session.commit()
        self.headers = self.token('platform')

    def token(self, name):
        with app.app_context():
            user = db.session.get(User, self.users[name])
            family_id = str(uuid.uuid4())
            db.session.add(SessionFamily(user_id=user.id, site_id=self.site_ids['BR'], family_id=family_id,
                                         current_refresh_jti=str(uuid.uuid4()),
                                         expires_at=datetime.utcnow() + timedelta(days=1)))
            db.session.commit()
            token = create_access_token(identity=str(user.id), additional_claims={
                'family_id': family_id, 'site_id': self.site_ids['BR'], 'site_code': 'BR', 'user_type': user.user_type})
        return {'Host': HOST, 'Authorization': 'Bearer ' + token}

    # helpers
    def plan(self, data, headers=None):
        return self.client.post(BASE + '/plan', data=data, content_type='application/json', headers=headers or self.headers)

    def preview_id(self, data):
        response = self.client.post(BASE + '/preview', data=data, content_type='application/json', headers=self.headers)
        self.assertEqual(response.status_code, 200, response.get_json())
        return response.get_json()['preview_id']

    def confirm(self, data, preview_id=None, headers=None):
        pid = preview_id or self.preview_id(data)
        return self.client.post(BASE + '/confirm?preview_id=' + pid, data=data, content_type='application/json',
                                headers=headers or self.headers)

    def counts(self):
        with sqlite3.connect(database_path) as c:
            return {t: c.execute(f'select count(*) from {t}').fetchone()[0]
                    for t in ('jobs', 'companies', 'company_sites', 'users', 'import_batches', 'import_job_sources')}

    # tests
    def test_flag_off_keeps_501_everywhere_and_zero_writes(self):
        app.config['IMPORT_EXECUTION_ENABLED'] = False
        before = self.counts()
        data = documento(empresa([vaga()]))
        caps = self.client.get(BASE + '/capabilities', headers=self.headers).get_json()
        self.assertFalse(caps['execution_enabled'])
        for response in (self.plan(data), self.confirm(data),
                         self.client.get(BASE + '/batches', headers=self.headers),
                         self.client.post(BASE + '/batches/1/revert', headers=self.headers)):
            self.assertEqual(response.status_code, 501)
            self.assertEqual(response.get_json()['code'], 'import_execution_not_implemented')
        self.assertEqual(self.counts(), before)

    def test_creates_pending_inactive_jobs_without_area_or_skills(self):
        data = documento(empresa([vaga(area='DevOps & Cloud'), vaga(id_fonte='1002', titulo='Outra vaga')]))
        response = self.confirm(data)
        self.assertEqual(response.status_code, 201, response.get_json())
        body = response.get_json()
        self.assertEqual((body['created'], body['skipped'], body['status']), (2, 0, 'applied'))
        with app.app_context():
            jobs = Job.query.filter(Job.company_id == self.company['a']).order_by(Job.id).all()
            self.assertEqual(len(jobs), 2)
            for job in jobs:
                self.assertEqual((job.status, job.is_active, job.area, job.area_id, len(job.skills)),
                                 ('pending', False, None, None, 0))
                self.assertEqual((job.work_modality, job.contract_type, job.seniority_level), ('remote', 'clt', 'pleno'))
                self.assertTrue(job.public_title_slug and job.public_company_slug)
                self.assertEqual(job.site_id, self.site_ids['BR'])
            self.assertEqual(ImportJobSource.query.count(), 2)
            actions = [e.action for e in AdminAuditEvent.query.order_by(AdminAuditEvent.id)]
            self.assertEqual(actions.count('job.created'), 2)
            self.assertIn('import.batch_applied', actions)

    def test_reupload_is_idempotent_and_never_duplicates(self):
        data = documento(empresa([vaga()]))
        self.assertEqual(self.confirm(data).status_code, 201)
        again = self.confirm(data)
        self.assertEqual(again.status_code, 422)
        self.assertEqual(again.get_json()['code'], 'import_nothing_to_create')
        plan = self.plan(data).get_json()
        self.assertEqual((plan['importable'], plan['rows'][0]['reason']), (0, 'already_imported'))
        # Different file, same external key plus one new
        data2 = documento(empresa([vaga(titulo='Título alterado'), vaga(id_fonte='2002')]))
        body = self.confirm(data2).get_json()
        self.assertEqual((body['created'], body['skipped']), (1, 1))
        with app.app_context():
            self.assertEqual(Job.query.count(), 2)

    def test_duplicate_inside_file_created_once(self):
        data = documento(empresa([vaga(), vaga()]))
        body = self.confirm(data).get_json()
        self.assertEqual((body['created'], body['skipped']), (1, 1))
        self.assertEqual(body['rows'][1]['reason'], 'duplicate_in_batch')
        # Same key with different content is a collision: preview blocks both, nothing is written.
        clash = documento(empresa([vaga(id_fonte='55'), vaga(id_fonte='55', titulo='Outro texto')]))
        before = self.counts()
        self.assertEqual(self.confirm(clash).status_code, 422)
        self.assertEqual(self.counts(), before)

    def test_company_rules_never_create_or_guess(self):
        before = self.counts()
        cases = [
            (empresa([vaga()], cnpj=None, slug=None), 'company_identity_missing'),
            (empresa([vaga()], nome_fantasia='Nova', cnpj='45.723.174/0001-10', slug='nova'), 'company_not_found'),
            (empresa([vaga(empresa='Empresa A')], slug='empresa-b'), None),  # conflict CNPJ A vs slug B
            (empresa([vaga(empresa='Empresa C')], nome_fantasia='Empresa C', cnpj='04.252.011/0001-10', slug='empresa-c'), 'company_not_approved'),
        ]
        for record, reason in cases:
            plan = self.plan(documento(record)).get_json()
            self.assertEqual(plan['importable'], 0, plan)
            if reason:
                self.assertEqual(plan['rows'][0]['reason'], reason)
            self.assertEqual(self.confirm(documento(record)).status_code, 422)
        self.assertEqual(self.counts(), before)

    def test_cnpj_optional_slug_identifies_company(self):
        # CNPJ is optional in every country: the (country, slug) pair identifies the company.
        by_slug = documento(empresa([vaga(empresa='Empresa B', id_fonte='7')], nome_fantasia='Empresa B', cnpj=None, slug='empresa-b'))
        self.assertEqual(self.plan(by_slug).get_json()['rows'][0]['reason'], 'ready')
        self.assertEqual(self.confirm(by_slug).status_code, 201)
        neither = documento(empresa([vaga(empresa='Empresa B', id_fonte='11')], nome_fantasia='Empresa B', cnpj=None, slug=None))
        self.assertEqual(self.confirm(neither).status_code, 422)
        self.assertEqual(self.plan(neither).get_json()['rows'][0]['reason'], 'company_identity_missing')
        unknown = documento(empresa([vaga(empresa='Empresa Z', id_fonte='12')], nome_fantasia='Empresa Z', cnpj=None, slug='empresa-z'))
        self.assertEqual(self.confirm(unknown).status_code, 422)
        first = documento(empresa([vaga(empresa='Empresa B', id_fonte='8')], nome_fantasia='Empresa B', cnpj=CNPJ_B, slug='empresa-b'))
        self.assertEqual(self.confirm(first).status_code, 201)
        by_cnpj = documento(empresa([vaga(empresa='Empresa B', id_fonte='9')], nome_fantasia='Empresa B', cnpj=CNPJ_B, slug=None))
        self.assertEqual(self.confirm(by_cnpj).status_code, 201)
        with app.app_context():
            self.assertEqual(Job.query.filter_by(company_id=self.company['b']).count(), 3)
        wrong = documento(empresa([vaga(empresa='Empresa B', id_fonte='10')], nome_fantasia='Empresa B', cnpj=CNPJ_B, slug='empresa-a'))
        self.assertEqual(self.confirm(wrong).status_code, 422)

    def test_missing_source_key_and_preview_errors_are_skipped(self):
        data = documento(empresa([vaga(fonte=None, id_fonte=None), vaga(id_fonte='5', descricao=None),
                                  vaga(id_fonte='6', titulo='x' * 101), vaga(id_fonte='7')]))
        plan = self.plan(data).get_json()
        self.assertEqual([r['reason'] for r in plan['rows']],
                         ['missing_source_key', 'preview_error', 'preview_error', 'ready'])
        body = self.confirm(data).get_json()
        self.assertEqual((body['created'], body['skipped']), (1, 3))

    def test_gupy_url_is_accepted_as_external_key(self):
        data = documento(empresa([vaga(fonte=None, id_fonte=None, url='https://empresa.gupy.io/jobs/777')]))
        self.assertEqual(self.confirm(data).status_code, 201)
        with app.app_context():
            self.assertEqual([(s.source, s.source_id) for s in ImportJobSource.query], [('gupy', '777')])

    def test_preview_id_must_match_document(self):
        data = documento(empresa([vaga()]))
        other = self.preview_id(documento(empresa([vaga(id_fonte='99')])))
        response = self.confirm(data, preview_id=other)
        self.assertEqual((response.status_code, response.get_json()['code']), (409, 'import_preview_mismatch'))
        for bad in ('', 'jipreview_xyz', 'x' * 40):
            r = self.client.post(BASE + '/confirm?preview_id=' + bad, data=data, content_type='application/json', headers=self.headers)
            self.assertEqual(r.status_code, 400)
        self.assertEqual(self.counts()['jobs'], 0)

    def test_batch_limit(self):
        app.config['IMPORT_EXECUTION_MAX_JOBS'] = 2
        data = documento(empresa([vaga(id_fonte=str(i)) for i in range(3)]))
        response = self.confirm(data)
        self.assertEqual((response.status_code, response.get_json()['code']), (413, 'import_batch_too_large'))
        self.assertEqual(self.counts()['jobs'], 0)

    def test_failure_mid_batch_rolls_back_everything(self):
        before = self.counts()
        data = documento(empresa([vaga(id_fonte='1'), vaga(id_fonte='2')]))
        pid = self.preview_id(data)
        from src.services import import_execution
        calls = {'n': 0}
        original = import_execution.apply_job_fields
        def boom(job, values):
            calls['n'] += 1
            if calls['n'] == 2:
                raise RuntimeError('synthetic failure')
            return original(job, values)
        with patch.object(import_execution, 'apply_job_fields', boom):
            response = self.confirm(data, preview_id=pid)
        self.assertEqual(response.status_code, 500)
        self.assertEqual(self.counts(), before)
        with app.app_context():
            self.assertEqual(AdminAuditEvent.query.count(), 0)

    def test_revert_archives_only_pending_and_keeps_published(self):
        data = documento(empresa([vaga(id_fonte='1'), vaga(id_fonte='2')]))
        batch_id = self.confirm(data).get_json()['batch_id']
        with app.app_context():
            first = ImportJobSource.query.order_by(ImportJobSource.id).first().job_id
        published = self.client.put(f'/api/admin/jobs/{first}', json={'status': 'active'}, headers=self.headers)
        self.assertEqual(published.status_code, 200, published.get_json())
        response = self.client.post(f'{BASE}/batches/{batch_id}/revert', headers=self.headers)
        self.assertEqual(response.status_code, 200, response.get_json())
        body = response.get_json()
        self.assertEqual((body['status'], body['archived'], body['kept_published']), ('reverted', 1, 1))
        with app.app_context():
            statuses = sorted(job.status for job in Job.query.all())
            self.assertEqual(statuses, ['active', 'archived'])
            self.assertEqual(Job.query.count(), 2)  # nothing deleted
        again = self.client.post(f'{BASE}/batches/{batch_id}/revert', headers=self.headers)
        self.assertEqual(again.status_code, 409)
        self.assertEqual(self.client.post(f'{BASE}/batches/999/revert', headers=self.headers).status_code, 404)
        listing = self.client.get(BASE + '/batches', headers=self.headers).get_json()['batches']
        self.assertEqual(listing[0]['status'], 'reverted')

    def test_quota_still_enforced_when_publishing_imported_jobs(self):
        data = documento(empresa([vaga(id_fonte='1'), vaga(id_fonte='2')]))
        self.assertEqual(self.confirm(data).status_code, 201)  # quota 1 does not block pending creation
        with app.app_context():
            ids = [s.job_id for s in ImportJobSource.query.order_by(ImportJobSource.id)]
        self.assertEqual(self.client.put(f'/api/admin/jobs/{ids[0]}', json={'status': 'active'}, headers=self.headers).status_code, 200)
        self.assertEqual(self.client.put(f'/api/admin/jobs/{ids[1]}', json={'status': 'active'}, headers=self.headers).status_code, 409)

    def test_only_platform_admin_no_agent_no_regional_admin(self):
        data = documento(empresa([vaga()]))
        app.config['IMPORT_PREVIEW_AGENT_TOKEN_SHA256'] = hashlib.sha256(AGENT.encode()).hexdigest()
        agent = {'Host': HOST, 'Authorization': 'Bearer ' + AGENT}
        regional = self.token('regional')
        for headers, status in ((agent, 403), (regional, 403), ({'Host': HOST}, 401)):
            for response in (self.plan(data, headers), self.confirm(data, preview_id='jipreview_' + 'a' * 32, headers=headers),
                             self.client.get(BASE + '/batches', headers=headers),
                             self.client.post(BASE + '/batches/1/revert', headers=headers)):
                self.assertEqual(response.status_code, status, (headers.keys(), response.get_json()))
        self.assertEqual(self.counts()['jobs'], 0)

    def test_mx_region_unavailable(self):
        data = documento(empresa([vaga()]))
        headers = dict(self.headers, Host='jobs-mx.invalid')
        # Platform admin WITHOUT an MX AdminSite link is forbidden, never silently served.
        self.assertEqual(self.plan(data, headers).status_code, 403)
        self.assertEqual(self.client.get(BASE + '/batches', headers=headers).status_code, 403)
        agent = {'Host': 'jobs-mx.invalid', 'Authorization': 'Bearer ' + AGENT}
        app.config['IMPORT_PREVIEW_AGENT_TOKEN_SHA256'] = hashlib.sha256(AGENT.encode()).hexdigest()
        self.assertEqual(self.client.post(BASE + '/preview', data=data, content_type='application/json', headers=agent).status_code, 404)

    def test_multipart_confirm_with_preview_id_field(self):
        import io
        data = documento(empresa([vaga()]))
        pid = self.preview_id(data)
        response = self.client.post(BASE + '/confirm', headers=self.headers, content_type='multipart/form-data',
                                    data={'file': (io.BytesIO(data), 'lote.json'), 'preview_id': pid})
        self.assertEqual(response.status_code, 201, response.get_json())
        bad = self.client.post(BASE + '/preview', headers=self.headers, content_type='multipart/form-data',
                               data={'file': (io.BytesIO(data), 'lote.json'), 'preview_id': pid})
        self.assertEqual(bad.status_code, 400)

    def test_csv_catalog_needs_identity_so_is_skipped(self):
        csv_data = ('fonte,id_fonte,url,titulo,empresa,cidade,uf,modalidade,contrato,senioridade,area,data_publicacao,coletado_em,descricao\n'
                    'gupy,1,https://a.gupy.io/jobs/1,Analista,Empresa A,Salvador,BA,remote,clt,pleno,,2026-11-20,2026-11-25,Texto\n').encode()
        import io
        response = self.client.post(BASE + '/plan', headers=self.headers, content_type='multipart/form-data',
                                    data={'file': (io.BytesIO(csv_data), 'vagas.csv')})
        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertEqual(response.get_json()['rows'][0]['reason'], 'company_identity_missing')

    def test_response_has_no_private_fields(self):
        data = documento(empresa([vaga(descricao='PRIVATE-DESCRIPTION-TEXT')]))
        text = json.dumps(self.plan(data).get_json()) + json.dumps(self.confirm(data).get_json())
        for secret in ('PRIVATE-DESCRIPTION-TEXT', '11222333000181', CNPJ_A, '_payload', '_company_id'):
            self.assertNotIn(secret, text)


if __name__ == '__main__':
    unittest.main()
