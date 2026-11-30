"""Pre-launch mode: inactive country closed to the public, open to platform admins.
Run alone: PYTHONPATH=.:tests python tests/test_prelaunch.py
"""
import os
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta

from flask_jwt_extended import create_access_token, create_refresh_token

fd, database_path = tempfile.mkstemp(prefix='portal-erp-jobs-prelaunch-', suffix='.db')
os.close(fd)
os.environ['SECRET_KEY'] = 'prelaunch-tests-secret-key-at-least-thirty-two'
os.environ['JWT_SECRET_KEY'] = 'prelaunch-tests-jwt-key-at-least-thirty-two'
os.environ['DATABASE_URL'] = f'sqlite:///{database_path}'
os.environ['CORS_ORIGINS'] = 'https://jobs.portalerp.com.br'
os.environ['ALLOW_ADMIN_SETUP'] = 'false'
os.environ['FLASK_ENV'] = 'testing'

from src.config import db  # noqa: E402
from src.main import app  # noqa: E402
from src.models import (  # noqa: E402
    Admin, AdminAuditEvent, AdminRole, AdminSite, Candidate, CandidateSite, Company,
    CompanySite, CompanyStatus, SessionFamily, Site, SiteDomain, SiteLocale, User,
)
from src.rate_limit import auth_rate_limiter  # noqa: E402

PASSWORD = 'ValidPassword123'
BR_HOST = 'jobs.portalerp.com.br'
MX_HOST = 'jobs-mx.invalid'


class PrelaunchTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app.config.update(TESTING=True)
        cls.client = app.test_client()

    @classmethod
    def tearDownClass(cls):
        with app.app_context():
            db.session.remove()
            db.drop_all()
            db.engine.dispose()
        os.unlink(database_path)

    def setUp(self):
        auth_rate_limiter.clear()
        app.config.update(AUTH_LOGIN_RATE_LIMIT=100, AUTH_LOGIN_RATE_WINDOW=900)
        with app.app_context():
            db.drop_all()
            db.create_all()
            br = Site(code='BR', name='Brasil', country_code='BR', default_locale='pt-BR',
                      currency_code='BRL', timezone='America/Sao_Paulo',
                      canonical_origin=f'https://{BR_HOST}', is_active=True)
            br.domains.append(SiteDomain(hostname=BR_HOST, is_primary=True, is_active=True))
            br.locales.append(SiteLocale(locale='pt-BR', is_default=True, is_active=True))
            # MX inactive, reachable for the tests through its own host (pre-launch).
            mx = Site(code='MX', name='México', country_code='MX', default_locale='es-MX',
                      currency_code='MXN', timezone='America/Mexico_City',
                      canonical_origin=f'https://{MX_HOST}', is_active=False)
            mx.domains.append(SiteDomain(hostname=MX_HOST, is_primary=True, is_active=True))
            mx.locales.append(SiteLocale(locale='es-MX', is_default=True, is_active=True))
            # AR inactive, no address at all (as in production).
            ar = Site(code='AR', name='Argentina', country_code='AR', default_locale='es-AR',
                      currency_code='ARS', timezone='America/Argentina/Buenos_Aires', is_active=False)
            db.session.add_all([br, mx, ar])
            db.session.flush()
            self.br_id, self.mx_id, self.ar_id = br.id, mx.id, ar.id
            self.users = {}
            for name, user_type in (('platform', 'admin'), ('regional', 'admin'), ('candidate', 'candidate')):
                user = User(email=f'{name}@example.invalid', user_type=user_type, is_active=True)
                user.set_password(PASSWORD)
                db.session.add(user)
                db.session.flush()
                self.users[name] = user.id
            self.admins = {}
            for name, platform in (('platform', True), ('regional', False)):
                admin = Admin(user_id=self.users[name], name=name, role=AdminRole.SUPER_ADMIN, is_platform_admin=platform)
                admin.set_role(AdminRole.SUPER_ADMIN)
                db.session.add(admin)
                db.session.flush()
                self.admins[name] = admin.id
                for site_id in (self.br_id, self.mx_id):
                    db.session.add(AdminSite(admin_id=admin.id, site_id=site_id, is_active=True))
            cand = Candidate(user_id=self.users['candidate'], first_name='C', last_name='MX')
            db.session.add(cand)
            db.session.flush()
            db.session.add(CandidateSite(candidate_id=cand.id, site_id=self.mx_id, is_active=True))
            owner = User(email='owner@example.invalid', user_type='company', is_active=True)
            owner.set_password(PASSWORD)
            other = User(email='other@example.invalid', user_type='company', is_active=True)
            other.set_password(PASSWORD)
            db.session.add_all([owner, other])
            db.session.flush()
            c1 = Company(user_id=owner.id, company_name='Empresa Uno', cnpj=None)
            c2 = Company(user_id=other.id, company_name='Empresa Dos', cnpj='RFC123456AB1')
            db.session.add_all([c1, c2])
            db.session.flush()
            self.company_id, self.other_company_id = c1.id, c2.id
            db.session.add_all([
                CompanySite(company_id=c1.id, site_id=self.br_id, status=CompanyStatus.APPROVED),
                CompanySite(company_id=c2.id, site_id=self.br_id, status=CompanyStatus.APPROVED),
            ])
            db.session.commit()

    # ------------------------------------------------------------------ helpers
    def _session(self, name, *, site_id, code, host):
        with app.app_context():
            user = db.session.get(User, self.users[name])
            claims = {'site_id': site_id, 'site_code': code, 'user_type': user.user_type, 'family_id': str(uuid.uuid4())}
            if user.user_type == 'admin':
                claims['admin_id'] = self.admins[name]
            jti = str(uuid.uuid4())
            db.session.add(SessionFamily(user_id=user.id, site_id=site_id, family_id=claims['family_id'],
                                         current_refresh_jti=jti, expires_at=datetime.utcnow() + timedelta(days=1)))
            access = create_access_token(identity=str(user.id), additional_claims=claims)
            refresh = create_refresh_token(identity=str(user.id), additional_claims={**claims, 'jti': jti})
            db.session.commit()
        return {'Authorization': f'Bearer {access}', 'Host': host}, refresh

    def _mx(self, name='platform'):
        return self._session(name, site_id=self.mx_id, code='MX', host=MX_HOST)

    def _br(self, name='platform'):
        return self._session(name, site_id=self.br_id, code='BR', host=BR_HOST)

    def _login(self, email, host):
        return self.client.post('/api/auth/login/admin', json={'email': email, 'password': PASSWORD}, headers={'Host': host})

    # ------------------------------------------------------------------ public stays closed
    def test_public_routes_of_inactive_country_stay_404(self):
        for path in ('/api/context', '/api/jobs/', '/api/companies/'):
            response = self.client.get(path, headers={'Host': MX_HOST})
            self.assertEqual(response.status_code, 404, path)
            self.assertEqual(response.get_json()['error']['code'], 'site_not_available', path)
        response = self.client.post('/api/auth/login/candidate', json={'email': 'candidate@example.invalid', 'password': PASSWORD}, headers={'Host': MX_HOST})
        self.assertEqual(response.status_code, 404)
        self.assertEqual(self.client.get('/api/sites', headers={'Host': BR_HOST}).get_json()['sites'][0]['code'], 'BR')
        self.assertEqual(len(self.client.get('/api/sites', headers={'Host': BR_HOST}).get_json()['sites']), 1)

    def test_admin_prefix_lookalike_is_not_prelaunch(self):
        response = self.client.get('/api/administrator', headers={'Host': MX_HOST})
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.get_json()['error']['code'], 'site_not_available')

    # ------------------------------------------------------------------ admin login
    def test_platform_admin_can_login_on_inactive_country(self):
        response = self._login('platform@example.invalid', MX_HOST)
        self.assertEqual(response.status_code, 200, response.get_json())

    def test_regional_admin_cannot_login_on_inactive_country(self):
        response = self._login('regional@example.invalid', MX_HOST)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(self._login('regional@example.invalid', BR_HOST).status_code, 200)

    def test_platform_admin_without_country_access_cannot_login(self):
        with app.app_context():
            AdminSite.query.filter_by(admin_id=self.admins['platform'], site_id=self.mx_id).one().is_active = False
            db.session.commit()
        self.assertEqual(self._login('platform@example.invalid', MX_HOST).status_code, 401)

    # ------------------------------------------------------------------ admin API
    def test_admin_api_open_for_platform_admin_only(self):
        headers, _ = self._mx('platform')
        response = self.client.get('/api/admin/site-context', headers=headers)
        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertEqual(response.get_json()['site']['code'], 'MX')
        self.assertTrue(response.get_json()['prelaunch'])
        self.assertEqual(self.client.get('/api/admin/companies', headers=headers).status_code, 200)
        regional, _ = self._mx('regional')
        for path in ('/api/admin/site-context', '/api/admin/companies', '/api/admin/sites'):
            response = self.client.get(path, headers=regional)
            self.assertEqual(response.status_code, 404, path)
        br_context = self.client.get('/api/admin/site-context', headers=self._br('regional')[0])
        self.assertEqual(br_context.status_code, 200)
        self.assertFalse(br_context.get_json()['prelaunch'])

    def test_refresh_of_non_admin_session_on_inactive_country_is_revoked(self):
        _, refresh = self._mx('candidate')
        response = self.client.post('/api/auth/refresh', headers={'Host': MX_HOST, 'Authorization': f'Bearer {refresh}'})
        self.assertIn(response.status_code, (401, 404))
        _, admin_refresh = self._mx('platform')
        response = self.client.post('/api/auth/refresh', headers={'Host': MX_HOST, 'Authorization': f'Bearer {admin_refresh}'})
        self.assertEqual(response.status_code, 200, response.get_json())

    # ------------------------------------------------------------------ importer
    def test_importer_reachable_for_platform_admin_on_inactive_country(self):
        headers, _ = self._mx('platform')
        for path in ('/api/admin/importacoes/capabilities', '/api/admin/importacoes/batches'):
            response = self.client.get(path, headers=headers)
            # 501 = global write switch off in tests; never the country 404.
            self.assertIn(response.status_code, (200, 501), (path, response.get_json()))
            self.assertNotEqual(response.get_json().get('code'), 'import_region_unavailable')
        regional, _ = self._mx('regional')
        response = self.client.get('/api/admin/importacoes/capabilities', headers=regional)
        self.assertIn(response.status_code, (403, 404))

    # ------------------------------------------------------------------ readiness / prepare / activate
    def test_prepare_is_idempotent_keeps_inactive_and_grants_access(self):
        headers, _ = self._br('platform')
        before = self.client.get('/api/admin/sites/AR/readiness', headers=headers)
        self.assertEqual(before.status_code, 200, before.get_json())
        body = before.get_json()
        self.assertFalse(body['can_activate'])
        self.assertFalse(body['admin_has_access'])
        response = self.client.post('/api/admin/sites/AR/prepare', headers=headers)
        self.assertEqual(response.status_code, 200, response.get_json())
        body = response.get_json()
        self.assertFalse(body['is_active'])
        self.assertEqual(set(body['changed']), {'domain', 'canonical_origin', 'locale', 'admin_access'})
        again = self.client.post('/api/admin/sites/AR/prepare', headers=headers)
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.get_json()['changed'], [])
        with app.app_context():
            site = db.session.get(Site, self.ar_id)
            self.assertFalse(site.is_active)
            self.assertEqual(site.canonical_origin, f'https://{BR_HOST}')
            self.assertEqual([(d.hostname, d.url_prefix, d.is_primary) for d in site.domains], [(BR_HOST, '/ar', True)])
            self.assertTrue(AdminSite.query.filter_by(admin_id=self.admins['platform'], site_id=self.ar_id, is_active=True).first())
            self.assertFalse(AdminSite.query.filter_by(admin_id=self.admins['regional'], site_id=self.ar_id).first())
            self.assertEqual(AdminAuditEvent.query.filter_by(action='site.prepared').count(), 2)
            br = db.session.get(Site, self.br_id)
            self.assertEqual([(d.hostname, d.url_prefix) for d in br.domains], [(BR_HOST, '')])
        ready = self.client.get('/api/admin/sites/AR/readiness', headers=headers).get_json()
        self.assertTrue(ready['can_activate'], ready)
        self.assertTrue(ready['admin_has_access'])
        # Public still closed after prepare.
        closed = self.client.get('/api/context', headers={'Host': BR_HOST, 'X-Regional-Prefix': '/ar'})
        self.assertNotEqual(closed.get_json().get('site', {}).get('code'), 'AR')
        # Activation is an explicit, separate step.
        activated = self.client.patch('/api/admin/sites/AR', json={'is_active': True}, headers=headers)
        self.assertEqual(activated.status_code, 200, activated.get_json())
        with app.app_context():
            self.assertTrue(db.session.get(Site, self.ar_id).is_active)

    def test_prepare_refuses_brazil_and_non_platform(self):
        headers, _ = self._br('platform')
        self.assertEqual(self.client.post('/api/admin/sites/BR/prepare', headers=headers).status_code, 400)
        regional, _ = self._br('regional')
        self.assertEqual(self.client.post('/api/admin/sites/AR/prepare', headers=regional).status_code, 403)
        self.assertEqual(self.client.get('/api/admin/sites/AR/readiness', headers=regional).status_code, 403)
        with app.app_context():
            self.assertEqual(db.session.get(Site, self.ar_id).domains, [])

    # ------------------------------------------------------------------ optional tax id in admin edit
    def test_admin_company_tax_id_optional(self):
        headers, _ = self._br('platform')
        url = f'/api/admin/companies/{self.company_id}'
        self.assertEqual(self.client.put(url, json={'cnpj': '  12.345.678/0001-90 '}, headers=headers).status_code, 200)
        with app.app_context():
            self.assertEqual(db.session.get(Company, self.company_id).cnpj, '12.345.678/0001-90')
        self.assertEqual(self.client.put(url, json={'cnpj': 'RFC123456AB1'}, headers=headers).status_code, 409)
        self.assertEqual(self.client.put(url, json={'cnpj': 'X' * 19}, headers=headers).status_code, 400)
        self.assertEqual(self.client.put(url, json={'cnpj': 123}, headers=headers).status_code, 400)
        self.assertEqual(self.client.put(url, json={'cnpj': ''}, headers=headers).status_code, 200)
        with app.app_context():
            self.assertIsNone(db.session.get(Company, self.company_id).cnpj)
        self.assertEqual(self.client.put(url, json={'name': 'Sem fiscal'}, headers=headers).status_code, 200)
        with app.app_context():
            self.assertIsNone(db.session.get(Company, self.company_id).cnpj)


if __name__ == '__main__':
    unittest.main(verbosity=1)
