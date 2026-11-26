"""Run as its own process. Disposable SQLite, actual JWT/login, no network."""
import os
import socket
import tempfile
import unittest
from datetime import datetime, timedelta
from urllib.parse import urlparse
from unittest.mock import patch

fd, database_path = tempfile.mkstemp(prefix='jobs-admin-invite-', suffix='.db')
os.close(fd)
os.environ.update(PYTHON_DOTENV_DISABLED='1', DATABASE_URL='sqlite:///' + database_path,
                  FLASK_ENV='testing', EMAIL_EVENTS_ENABLED='false', EMAIL_PROVIDER='',
                  MAIL_API_TOKEN='', MAIL_API_BASE_URL='', ALLOW_ADMIN_SETUP='false')
from src.config import db
from src.main import app
from src.models import Admin, AdminRole, AdminPermission, AdminSite, Company, CompanySite, CompanyUser, User, Site, SiteDomain, Job
from src.models.company_team import CompanyInvitation, CompanyAuditEvent
from src.models.admin_scope import AdminAuditEvent
from src.rate_limit import auth_rate_limiter

HOST = {'Host': 'invite-br.invalid'}
PASSWORD = 'LabInvite2026'


class AdminCompanyAccessTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app.config.update(TESTING=True, EMAIL_EVENTS_ENABLED=False)
        cls.client = app.test_client()
        cls.no_network = patch.object(socket.socket, 'connect', side_effect=AssertionError('No network allowed'))
        cls.no_network.start()

    @classmethod
    def tearDownClass(cls):
        with app.app_context():
            db.session.remove(); db.drop_all(); db.engine.dispose()
        cls.no_network.stop()
        os.unlink(database_path)

    def setUp(self):
        auth_rate_limiter.clear()
        with app.app_context():
            db.drop_all(); db.create_all()
            self.sites = {}
            for code, host in [('BR', 'invite-br.invalid'), ('US', 'invite-us.invalid')]:
                site = Site(code=code, country_code=code, name=code, default_locale='pt-BR' if code == 'BR' else 'en-US',
                            timezone='America/Sao_Paulo', currency_code='BRL', canonical_origin='https://' + host, is_active=True)
                site.domains.append(SiteDomain(hostname=host, is_active=True, is_primary=True))
                db.session.add(site); db.session.flush(); self.sites[code] = site.id
            self.admins = {}
            for name, role in [('super', AdminRole.SUPER_ADMIN), ('normal', AdminRole.ADMIN), ('moderator', AdminRole.MODERATOR)]:
                user = User(email=name+'@example.invalid', user_type='admin', is_active=True)
                user.set_password(PASSWORD); db.session.add(user); db.session.flush()
                admin = Admin(user_id=user.id, name=name, role=role); admin.set_role(role)
                db.session.add(admin); db.session.flush(); self.admins[name] = admin.id
                db.session.add(AdminSite(admin_id=admin.id, site_id=self.sites['BR'], is_active=True))
            self.company_ids = {}
            for name, code, status in [('batch', 'BR', 'approved'), ('pending', 'BR', 'pending'), ('foreign', 'US', 'approved')]:
                technical = User(email='perfil-'+name+'@sem-login.jobs.invalid', user_type='company', is_active=True, password_hash=None)
                db.session.add(technical); db.session.flush()
                company = Company(user_id=technical.id, company_name='Empresa '+name, cnpj='LAB-'+name)
                db.session.add(company); db.session.flush(); self.company_ids[name] = company.id
                db.session.add(CompanySite(company_id=company.id, site_id=self.sites[code], status=status, max_active_jobs=5))
                if name == 'batch':
                    self.technical_id = technical.id
            db.session.add(User(email='candidate@example.invalid', user_type='candidate', is_active=True))
            db.session.commit()
        self.base = '/api/admin/companies/' + str(self.company_ids['batch'])
        self.headers = self.login('super@example.invalid', 'admin')

    def login(self, email, kind):
        response = self.client.post('/api/auth/login/'+kind, headers=HOST, json={'email': email, 'password': PASSWORD})
        self.assertEqual(response.status_code, 200, response.get_json())
        return {**HOST, 'Authorization': 'Bearer ' + response.get_json()['access_token']}

    def invite(self, email='new-owner@example.invalid', **extra):
        return self.client.post(self.base+'/invitations', headers=self.headers,
                                json={'email': email, 'name': 'Responsável Local', 'position': 'Gestão', **extra})

    def raw_token(self, response):
        self.assertIn(response.status_code, (200, 201), response.get_json())
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        self.assertEqual(response.get_json()['delivery'], 'manual')
        return urlparse(response.get_json()['invitation_url']).path.rsplit('/', 1)[-1]

    def test_permission_every_method_and_capability(self):
        paths = [('GET', '/access'), ('POST', '/invitations'), ('POST', '/invitations/1/resend'), ('DELETE', '/invitations/1')]
        for name in ('normal', 'moderator'):
            headers = self.login(name+'@example.invalid', 'admin')
            self.assertFalse(self.client.get('/api/admin/access-capabilities', headers=headers).get_json()['can_manage_company_access'])
            for method, suffix in paths:
                result = self.client.open(self.base+suffix, method=method, headers=headers, json={})
                self.assertEqual(result.status_code, 403)
                self.assertEqual(result.headers['Cache-Control'], 'no-store')
        for method, suffix in paths:
            self.assertEqual(self.client.open(self.base+suffix, method=method, headers=HOST, json={}).status_code, 401)
        with app.app_context():
            db.session.get(Admin, self.admins['normal']).update_permission(AdminPermission.MANAGE_COMPANY_ACCESS, True)
            db.session.commit()
        headers = self.login('normal@example.invalid', 'admin')
        self.assertTrue(self.client.get('/api/admin/access-capabilities', headers=headers).get_json()['can_manage_company_access'])
        self.assertEqual(self.client.get(self.base+'/access', headers=headers).status_code, 200)

    def test_site_and_approval_isolation_every_operation(self):
        for company, expected in [('foreign', 404), ('pending', 403)]:
            base = '/api/admin/companies/'+str(self.company_ids[company])
            for method, suffix in [('GET','/access'),('POST','/invitations'),('POST','/invitations/1/resend'),('DELETE','/invitations/1')]:
                self.assertEqual(self.client.open(base+suffix, method=method, headers=self.headers, json={}).status_code, expected)
        self.assertEqual(self.client.get(self.base+'/access', headers={**self.headers, 'Host':'invite-us.invalid'}).status_code, 403)
        with app.app_context():
            AdminSite.query.filter_by(admin_id=self.admins['super']).one().is_active = False; db.session.commit()
        self.assertEqual(self.client.get(self.base+'/access', headers=self.headers).status_code, 403)

    def test_manual_create_accept_login_company_jobs_and_technical_untouched(self):
        with patch('src.routes.company_team.send_company_invitation_email', side_effect=AssertionError('Must never send')):
            created = self.invite()
        token = self.raw_token(created)
        self.assertEqual(created.get_json()['invitation']['role'], 'owner')
        with app.app_context():
            invitation = db.session.get(CompanyInvitation, created.get_json()['invitation']['id'])
            self.assertNotEqual(invitation.token_hash, token)
            self.assertEqual(invitation.invited_by_user_id, db.session.get(Admin, self.admins['super']).user_id)
            self.assertAlmostEqual((invitation.expires_at-datetime.utcnow()).total_seconds(), 72*3600, delta=10)
            self.assertEqual(CompanyAuditEvent.query.first().details['admin_id'], self.admins['super'])
            self.assertEqual(AdminAuditEvent.query.count(), 1)
        path='/api/company-team/invitations/'+token
        self.assertEqual(self.client.get(path, headers={**HOST,'Host':'invite-us.invalid'}).status_code, 404)
        preview=self.client.get(path, headers=HOST)
        self.assertEqual(preview.status_code,200)
        self.assertNotEqual(preview.get_json()['invitation']['email'], 'new-owner@example.invalid')
        self.assertEqual(self.client.post(path, headers=HOST, json={'password':PASSWORD}).status_code,400)
        self.assertEqual(self.client.post(path, headers=HOST, json={'password':PASSWORD,'accept_terms':True,'accept_privacy':True}).status_code,200)
        self.assertEqual(self.client.post(path, headers=HOST, json={'password':PASSWORD,'accept_terms':True,'accept_privacy':True}).status_code,404)
        headers=self.login('new-owner@example.invalid','company')
        me=self.client.get('/api/auth/me',headers=headers)
        self.assertEqual(me.status_code,200,me.get_json())
        self.assertEqual(me.get_json()['role'],'owner')
        self.assertTrue(me.get_json()['permissions']['manage_jobs'])
        for endpoint in ('/api/companies/','/api/jobs/my-jobs','/api/company-team/members'):
            response=self.client.get(endpoint,headers=headers)
            self.assertEqual(response.status_code,200,response.get_json())
        job=self.client.post('/api/jobs/',headers=headers,json={'title':'Analista local','description':'Vaga fictícia para homologação','work_modality':'remote','employment_type':'full_time'})
        self.assertEqual(job.status_code,201,job.get_json())
        self.assertEqual(self.client.get(self.base+'/access',headers=headers).status_code,403)
        access=self.client.get(self.base+'/access',headers=self.headers).get_json()
        self.assertEqual(access['members'][0]['email'],'new-owner@example.invalid')
        self.assertEqual(access['invitations'][0]['status'],'accepted')
        with app.app_context():
            technical=db.session.get(User,self.technical_id)
            self.assertEqual(technical.email,'perfil-batch@sem-login.jobs.invalid')
            self.assertIsNone(technical.password_hash)
            self.assertEqual(db.session.get(Company,self.company_ids['batch']).user_id,self.technical_id)
            self.assertEqual(CompanyUser.query.filter_by(user_id=self.technical_id).count(),0)
            self.assertEqual(CompanyUser.query.filter_by(role='owner',is_active=True).count(),1)

    def test_resend_rotates_cancel_invalidates_and_never_returns_tokens_in_get(self):
        created=self.invite(); first=self.raw_token(created); inv=created.get_json()['invitation']['id']
        self.assertEqual(self.invite().status_code,409)
        resent=self.client.post(self.base+f'/invitations/{inv}/resend',headers=self.headers)
        second=self.raw_token(resent); self.assertNotEqual(first,second)
        self.assertEqual(self.client.get('/api/company-team/invitations/'+first,headers=HOST).status_code,404)
        self.assertEqual(self.client.get('/api/company-team/invitations/'+second,headers=HOST).status_code,200)
        listing=self.client.get(self.base+'/access',headers=self.headers)
        self.assertEqual(listing.headers['Cache-Control'],'no-store')
        self.assertNotIn('token',listing.get_data(as_text=True)); self.assertNotIn(second,listing.get_data(as_text=True))
        cancelled=self.client.delete(self.base+f'/invitations/{inv}',headers=self.headers)
        self.assertEqual(cancelled.status_code,200)
        self.assertEqual(self.client.get('/api/company-team/invitations/'+second,headers=HOST).status_code,404)
        self.assertEqual(self.client.post(self.base+f'/invitations/{inv}/resend',headers=self.headers).status_code,404)
        self.assertEqual(self.client.delete(self.base+f'/invitations/{inv}',headers=self.headers).status_code,404)

    def test_expiry_projection_get_does_not_write_and_can_renew(self):
        result=self.invite(); token=self.raw_token(result); inv=result.get_json()['invitation']['id']
        with app.app_context():
            db.session.get(CompanyInvitation,inv).expires_at=datetime.utcnow()-timedelta(seconds=1); db.session.commit()
        self.assertEqual(self.client.get(self.base+'/access',headers=self.headers).get_json()['invitations'][0]['status'],'expired')
        with app.app_context(): self.assertEqual(db.session.get(CompanyInvitation,inv).status,'pending')
        self.assertEqual(self.client.get('/api/company-team/invitations/'+token,headers=HOST).status_code,404)
        self.assertEqual(self.client.post(self.base+f'/invitations/{inv}/resend',headers=self.headers).status_code,200)

    def test_duplicates_candidate_active_team_validation_and_foreign_invitation(self):
        self.assertEqual(self.invite('candidate@example.invalid').status_code,409)
        with app.app_context():
            user=User(email='active@example.invalid',user_type='company'); db.session.add(user); db.session.flush()
            db.session.add(CompanyUser(company_id=self.company_ids['foreign'],user_id=user.id,name='Ativo',role='viewer',is_active=True,invitation_accepted=True)); db.session.commit()
        self.assertEqual(self.invite('active@example.invalid').status_code,409)
        self.assertEqual(self.invite('perfil-batch@sem-login.jobs.invalid').status_code,400)
        for extra in ({'role':'invalid'},{'role':None},{'name':''},{'position':'x'*101},{'email':'invalid'},{'email':'a@b\n.com'}):
            result=self.client.post(self.base+'/invitations',headers=self.headers,json={'name':'Local','email':'valid@example.invalid',**extra})
            self.assertEqual(result.status_code,400,result.get_json())
        for role in ('owner','admin','hr','viewer'):
            self.assertEqual(self.invite(role+'@example.invalid',role=role).status_code,201)
        with app.app_context():
            other=CompanyInvitation(company_id=self.company_ids['batch'],site_id=self.sites['US'],name='Foreign',email='foreign-invite@example.invalid',role='owner',token_hash='a'*64,expires_at=datetime.utcnow()+timedelta(days=1),invited_by_user_id=self.technical_id)
            db.session.add(other); db.session.commit(); foreign_id=other.id
        self.assertNotIn('foreign-invite',self.client.get(self.base+'/access',headers=self.headers).get_data(as_text=True))
        self.assertEqual(self.client.post(self.base+f'/invitations/{foreign_id}/resend',headers=self.headers).status_code,404)
        self.assertEqual(self.client.delete(self.base+f'/invitations/{foreign_id}',headers=self.headers).status_code,404)

    def test_manual_gate_forced_even_if_provider_sensitive_links_approved(self):
        with patch('src.routes.company_team.configured_email_provider',return_value='configured'), patch('src.routes.company_team.email_transport_allows_sensitive_links',return_value=True), patch('src.routes.company_team.send_company_invitation_email',side_effect=AssertionError('No real email')):
            self.raw_token(self.invite())

    def test_inactive_member_returned_and_no_store_router_context_errors(self):
        with app.app_context():
            user=User(email='inactive@example.invalid',user_type='company'); db.session.add(user); db.session.flush()
            db.session.add(CompanyUser(company_id=self.company_ids['batch'],user_id=user.id,name='Inativo',role='viewer',is_active=False,invitation_accepted=True)); db.session.commit()
        self.assertFalse(self.client.get(self.base+'/access',headers=self.headers).get_json()['members'][0]['is_active'])
        for method,path,headers in [('POST',self.base+'/access',self.headers),('GET',self.base+'/access',{'Host':'unknown.invalid'}),('GET','/api/admin/companies/not-id/access',self.headers)]:
            response=self.client.open(path,method=method,headers=headers)
            self.assertEqual(response.headers['Cache-Control'],'no-store')


if __name__ == '__main__': unittest.main()
