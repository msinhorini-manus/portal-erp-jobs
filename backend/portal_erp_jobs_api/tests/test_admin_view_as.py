"""Independent SQLite/JWT suite; local only and no network. Run alone."""
import os
import socket
import tempfile
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

fd, database_path = tempfile.mkstemp(prefix='jobs-viewas-', suffix='.db')
os.close(fd)
os.environ.update(PYTHON_DOTENV_DISABLED='1', DATABASE_URL='sqlite:///' + database_path,
                  FLASK_ENV='testing', EMAIL_EVENTS_ENABLED='false', EMAIL_PROVIDER='',
                  MAIL_API_TOKEN='', MAIL_API_BASE_URL='', ALLOW_ADMIN_SETUP='false')
from src.config import db
from src.main import app
from src.models import Admin, AdminRole, AdminPermission, AdminSite, Company, CompanySite, CompanyUser, User, Site, SiteDomain, Job, Candidate, CandidateSite, Application
from src.models.company_team import CompanyInvitation
from src.models.admin_scope import AdminAuditEvent
from src.models.candidate import CandidateSkill
from src.models.job import Skill
from src.models.experience import Experience
from src.rate_limit import auth_rate_limiter

HOST = {'Host': 'view-br.invalid'}
PASSWORD = 'LabView2026'


class AdminViewAsTests(unittest.TestCase):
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
            self.sites = {}; self.admins = {}; self.companies = {}; self.candidates = {}
            for code in ('BR', 'US'):
                site = Site(code=code, country_code=code, name=code, default_locale='pt-BR', timezone='America/Sao_Paulo', currency_code='BRL', is_active=True)
                site.domains.append(SiteDomain(hostname='view-' + code.lower() + '.invalid', is_active=True, is_primary=True))
                db.session.add(site); db.session.flush(); self.sites[code] = site.id
            for name, role in [('super', AdminRole.SUPER_ADMIN), ('normal', AdminRole.ADMIN), ('moderator', AdminRole.MODERATOR)]:
                user = User(email=name+'@example.invalid', user_type='admin', is_active=True); user.set_password(PASSWORD)
                db.session.add(user); db.session.flush()
                admin = Admin(user_id=user.id, name=name, role=role); admin.set_role(role)
                db.session.add(admin); db.session.flush(); self.admins[name] = admin.id
                db.session.add(AdminSite(admin_id=admin.id, site_id=self.sites['BR'], is_active=True))
            for code in ('BR', 'US'):
                owner = User(email='company-'+code+'@example.invalid', user_type='company'); owner.set_password(PASSWORD)
                db.session.add(owner); db.session.flush()
                company = Company(user_id=owner.id, company_name='Global '+code, cnpj='SECRET-CNPJ-'+code, phone='SECRET-PHONE')
                db.session.add(company); db.session.flush(); self.companies[code] = company.id
                db.session.add(CompanySite(company_id=company.id, site_id=self.sites[code], status='approved', display_name='Regional '+code, description='Descrição local', is_member=code=='BR', max_active_jobs=5, city='São Paulo', state='SP'))
                user = User(email='maria-'+code+'@example.invalid', user_type='candidate', reset_token='SECRET-RESET'); user.set_password(PASSWORD)
                db.session.add(user); db.session.flush()
                candidate = Candidate(user_id=user.id, first_name='Maria', last_name=code, phone='SECRET-PHONE', current_title='Consultora ERP', resume_url='https://cv.invalid/SECRET-CV.pdf', professional_summary='Resumo profissional', linkedin_url='https://linkedin.com/in/local', github_url='javascript:alert(1)', updated_at=datetime(2026, 11, 25, 2, 30))
                db.session.add(candidate); db.session.flush(); self.candidates[code] = candidate.id
                db.session.add(CandidateSite(candidate_id=candidate.id, site_id=self.sites[code], is_active=code=='US'))
            db.session.flush()
            self.jobs = []
            for n, status in enumerate(('active', 'closed', 'pending', 'archived', 'rejected')):
                job = Job(company_id=self.companies['BR'], site_id=self.sites['BR'], title='Vaga '+str(n), description='Descrição', status=status, created_at=datetime(2026, 11, 25, 2, 30)+timedelta(minutes=n))
                db.session.add(job); db.session.flush(); self.jobs.append(job.id)
                db.session.add(Application(job_id=job.id, candidate_id=self.candidates['BR'], site_id=self.sites['BR'], status=('applied','reviewing','interview','accepted','rejected')[n], applied_at=datetime(2026, 11, 25, 2, 30)))
            # Same company and candidate have foreign activity; must not enter local totals.
            db.session.add(CompanySite(company_id=self.companies['BR'], site_id=self.sites['US'], status='approved'))
            db.session.add(CandidateSite(candidate_id=self.candidates['BR'], site_id=self.sites['US']))
            db.session.flush()
            job = Job(company_id=self.companies['BR'], site_id=self.sites['US'], title='FOREIGN SECRET JOB', description='Secret', status='active')
            db.session.add(job); db.session.flush()
            db.session.add(Application(job_id=job.id, candidate_id=self.candidates['BR'], site_id=self.sites['US'], status='applied'))
            for n, active in enumerate((True, False)):
                user = User(email=f'team{n}@example.invalid', user_type='company'); db.session.add(user); db.session.flush()
                db.session.add(CompanyUser(company_id=self.companies['BR'], user_id=user.id, name='Ativo' if active else 'INACTIVE SECRET', role='owner' if active else 'viewer', is_active=active, invitation_accepted=True, phone='SECRET-PHONE', invitation_token='SECRET-TOKEN'))
            for n, code, status, expiry in [(1,'BR','pending',1),(2,'BR','pending',-1),(3,'BR','accepted',1),(4,'US','pending',1)]:
                db.session.add(CompanyInvitation(company_id=self.companies['BR'], site_id=self.sites[code], email=f'invite{n}@example.invalid', name='Pendente '+str(n), role='hr', status=status, token_hash=str(n)*64, expires_at=datetime.utcnow()+timedelta(days=expiry), invited_by_user_id=db.session.get(Company,self.companies['BR']).user_id))
            skill = Skill(name='SAP'); db.session.add(skill); db.session.flush()
            db.session.add(CandidateSkill(candidate_id=self.candidates['BR'], skill_id=skill.id, proficiency_level=3))
            db.session.commit()
        self.paths = [f'/api/admin/companies/{self.companies["BR"]}/view', f'/api/admin/candidates/{self.candidates["BR"]}/view']
        self.headers = self.login('super')

    def login(self, name):
        response = self.client.post('/api/auth/login/admin', headers=HOST, json={'email':name+'@example.invalid','password':PASSWORD})
        self.assertEqual(response.status_code, 200, response.get_json())
        return {**HOST, 'Authorization':'Bearer '+response.get_json()['access_token']}

    def test_authentication_permission_and_capability(self):
        for path in self.paths:
            response = self.client.get(path, headers=HOST)
            self.assertEqual(response.status_code,401); self.assertEqual(response.headers['Cache-Control'],'no-store')
        for name in ('normal','moderator'):
            headers = self.login(name)
            self.assertFalse(self.client.get('/api/admin/access-capabilities',headers=headers).get_json()['can_view_accounts_as'])
            for path in self.paths:
                response = self.client.get(path,headers=headers)
                self.assertEqual(response.status_code,403); self.assertEqual(response.headers['Cache-Control'],'no-store')
        self.assertTrue(self.client.get('/api/admin/access-capabilities',headers=self.headers).get_json()['can_view_accounts_as'])
        with app.app_context():
            db.session.get(Admin,self.admins['normal']).update_permission(AdminPermission.VIEW_ACCOUNTS_AS,True); db.session.commit()
        for path in self.paths: self.assertEqual(self.client.get(path,headers=self.login('normal')).status_code,200)

    def test_site_isolation_and_inactive_candidate_membership_same_as_admin(self):
        for kind, ids in [('companies',self.companies),('candidates',self.candidates)]:
            response = self.client.get(f'/api/admin/{kind}/{ids["US"]}/view',headers=self.headers)
            self.assertEqual(response.status_code,404); self.assertEqual(response.headers['Cache-Control'],'no-store')
        for path in self.paths:
            self.assertNotIn('FOREIGN SECRET JOB',self.client.get(path,headers=self.headers).get_data(as_text=True))
            self.assertEqual(self.client.get(path,headers={**self.headers,'Host':'view-us.invalid'}).status_code,403)
        self.assertEqual(self.client.get(self.paths[1],headers=self.headers).status_code,200)
        with app.app_context():
            AdminSite.query.filter_by(admin_id=self.admins['super']).one().is_active=False; db.session.commit()
        for path in self.paths: self.assertEqual(self.client.get(path,headers=self.headers).status_code,403)

    def test_sensitive_fields_never_serialized(self):
        for path in self.paths:
            response = self.client.get(path,headers=self.headers); self.assertEqual(response.status_code,200)
            text = response.get_data(as_text=True).lower()
            for field in ('cpf','cnpj','phone','birth','resume_url','password','token','notes','secret-cv','secret-phone','secret-reset','invitation_url','user_id'):
                self.assertNotIn(field,text)
        data = self.client.get(self.paths[1],headers=self.headers).get_json()
        self.assertEqual(data['candidate']['email_masked'],'ma***@example.invalid')
        self.assertIsNone(data['candidate']['professional_links']['github'])
        self.assertIsNone(data['candidate']['seniority_level']); self.assertIsNone(data['candidate']['preferred_work_modality'])
        self.assertTrue(data['resume_status']['has_resume']); self.assertEqual(data['resume_status']['updated_at_source'],'candidate_profile')
        self.assertEqual(data['resume_status']['updated_at'],'2026-11-25T02:30:00Z')

    def test_methods_router_no_store(self):
        for path in self.paths:
            for method in ('POST','PUT','PATCH','DELETE','HEAD','OPTIONS'):
                response=self.client.open(path,method=method,headers=self.headers,json={})
                self.assertEqual(response.status_code,405); self.assertEqual(response.headers['Cache-Control'],'no-store')
        for kind in ('companies','candidates'):
            response=self.client.get(f'/api/admin/{kind}/not-id/view',headers=self.headers)
            self.assertEqual(response.status_code,404); self.assertEqual(response.headers['Cache-Control'],'no-store')
        for path in self.paths:
            response=self.client.get(path,headers={'Host':'unknown.invalid'})
            self.assertEqual(response.headers['Cache-Control'],'no-store')

    def test_company_summary_team_invitations_and_pagination(self):
        data=self.client.get(self.paths[0]+'?per_page=2&page=2',headers=self.headers).get_json()
        self.assertEqual(data['summary']['total_jobs'],5); self.assertEqual(data['summary']['total_applications'],5)
        self.assertEqual(data['summary']['job_status_counts']['active'],1)
        self.assertEqual(data['company']['name'],'Regional BR'); self.assertTrue(data['company']['is_member'])
        self.assertEqual(data['jobs']['total'],5); self.assertEqual(data['jobs']['pages'],3); self.assertEqual(data['jobs']['current_page'],2)
        self.assertEqual(len(data['jobs']['items']),2); self.assertEqual(data['jobs']['items'][0]['title'],'Vaga 2')
        self.assertEqual(data['jobs']['items'][0]['applications_count'],1); self.assertEqual(data['jobs']['items'][0]['application_status_counts']['interview'],1)
        self.assertEqual([m['name'] for m in data['team']],['Ativo'])
        self.assertEqual([i['name'] for i in data['pending_invitations']],['Pendente 1'])
        with app.app_context():
            CompanySite.query.filter_by(company_id=self.companies['BR'],site_id=self.sites['BR']).one().status='pending'; db.session.commit()
        self.assertEqual(self.client.get(self.paths[0],headers=self.headers).status_code,200)

    def test_candidate_pagination_invalid_empty_and_bounded(self):
        for path, key in zip(self.paths,('jobs','applications')):
            data=self.client.get(path+'?per_page=2&page=2',headers=self.headers).get_json()[key]
            self.assertEqual(data['total'],5); self.assertEqual(len(data['items']),2); self.assertEqual(data['pages'],3)
            self.assertEqual(self.client.get(path+'?page=99',headers=self.headers).get_json()[key]['items'],[])
            self.assertEqual(self.client.get(path+'?per_page=999',headers=self.headers).get_json()[key]['per_page'],100)
            for query in ('?page=0','?page=no','?per_page=-1'):
                self.assertEqual(self.client.get(path+query,headers=self.headers).status_code,400)

    def test_audit_every_successful_open_metadata_only_and_no_domain_mutations(self):
        with app.app_context():
            before={model.__tablename__: [tuple(row) for row in db.session.execute(model.__table__.select()).all()] for model in (Candidate, CandidateSite, Company, CompanySite, Job, Application, CompanyUser, CompanyInvitation, User)}
        for path in self.paths:
            self.assertEqual(self.client.get(path,headers=self.headers).status_code,200)
            self.assertEqual(self.client.get(path+'?page=2',headers=self.headers).status_code,200)
        with app.app_context():
            events=AdminAuditEvent.query.order_by(AdminAuditEvent.id).all(); self.assertEqual(len(events),4)
            self.assertEqual([e.action for e in events],['admin_view_company']*2+['admin_view_candidate']*2)
            for event in events:
                self.assertEqual(event.actor_admin_id,self.admins['super']); self.assertEqual(event.site_id,self.sites['BR'])
                self.assertEqual(event.details,{'read_only':True}); self.assertEqual(event.target_id,str(self.companies['BR'] if event.target_type=='company' else self.candidates['BR']))
            after={model.__tablename__: [tuple(row) for row in db.session.execute(model.__table__.select()).all()] for model in (Candidate, CandidateSite, Company, CompanySite, Job, Application, CompanyUser, CompanyInvitation, User)}
            self.assertEqual(before,after)

    def test_audit_failure_is_closed_and_rollback(self):
        with patch('src.routes.admin_view_as._audit_admin',side_effect=RuntimeError('SECRET INTERNAL')):
            response=self.client.get(self.paths[0],headers=self.headers)
            self.assertEqual(response.status_code,500); self.assertNotIn('SECRET',response.get_data(as_text=True))
        with app.app_context(): self.assertEqual(AdminAuditEvent.query.count(),0)

    def test_resume_none_and_structured_only(self):
        with app.app_context():
            candidate=db.session.get(Candidate,self.candidates['BR']); candidate.resume_url=None; candidate.professional_summary=None
            CandidateSkill.query.filter_by(candidate_id=candidate.id).delete(); db.session.commit()
        status=self.client.get(self.paths[1],headers=self.headers).get_json()['resume_status']
        self.assertEqual(status,{'has_resume':False,'updated_at':None,'updated_at_source':None})
        with app.app_context():
            db.session.add(Experience(candidate_id=self.candidates['BR'],job_title='SECRET EXPERIENCE',company_name='PRIVATE')); db.session.commit()
        response=self.client.get(self.paths[1],headers=self.headers)
        self.assertTrue(response.get_json()['resume_status']['has_resume']); self.assertNotIn('SECRET EXPERIENCE',response.get_data(as_text=True))


if __name__ == '__main__': unittest.main()
