"""Local SQLite fixture; run this module alone (no production data or emails)."""
import os
import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path

scratch = tempfile.TemporaryDirectory(prefix='jobs-company-profile-')
os.environ.update(PYTHON_DOTENV_DISABLED='1', DATABASE_URL=f'sqlite:///{scratch.name}/test.sqlite',
                  FLASK_ENV='testing', EMAIL_EVENTS_ENABLED='false', EMAIL_PROVIDER='', ALLOW_ADMIN_SETUP='false')
from src.config import db
from src.main import app
from src.models import User, Site, SiteDomain, SiteLocale, Company, CompanySite, CompanyUser, Candidate, CandidateSite, Job, Application
from src.models.candidate import CandidateSkill
from src.models.job import Skill
from src.models.experience import Experience
from src.models.education import Education
from src.models.certification import Certification
from src.models.project import Project
from src.models.language import Language
from src.models.company_team import CompanyAuditEvent
from src.rate_limit import auth_rate_limiter


class CompanyCandidateProfileTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app.config.update(TESTING=True, EMAIL_PROVIDER='', EMAIL_EVENTS_ENABLED=False,
                          CANDIDATE_RESUME_UPLOAD_DIR=f'{scratch.name}/uploads', REGIONAL_ALLOW_DEVELOPMENT_FALLBACK=False)
        Path(app.config['CANDIDATE_RESUME_UPLOAD_DIR']).mkdir()
        (Path(app.config['CANDIDATE_RESUME_UPLOAD_DIR']) / 'ficticio.pdf').write_bytes(b'%PDF-1.4\nCV ficticio\n%%EOF')
        cls.client = app.test_client()

    @classmethod
    def tearDownClass(cls):
        with app.app_context():
            db.session.remove(); db.drop_all(); db.engine.dispose()
        scratch.cleanup()

    def setUp(self):
        auth_rate_limiter.clear()
        self.tokens = {}
        with app.app_context():
            db.drop_all(); db.create_all()
            sites = []
            for code in ('BR', 'MX'):
                site = Site(code=code, name=code, country_code=code, default_locale='pt-BR', timezone='UTC', currency_code='BRL', canonical_origin='https://jobs.portalerp.com', is_active=True)
                site.domains.append(SiteDomain(hostname='jobs.portalerp.com', url_prefix='/'+code.lower(), is_primary=True, is_active=True))
                site.locales.append(SiteLocale(locale='pt-BR', is_default=True, is_active=True))
                db.session.add(site); sites.append(site)
            db.session.flush(); self.site_id, self.other_site_id = [s.id for s in sites]
            self.companies = []
            for n in (1, 2):
                user = User(email=f'owner{n}@example.invalid', user_type='company', is_active=True); user.set_password('LocalProfile2026')
                db.session.add(user); db.session.flush()
                company = Company(user_id=user.id, company_name=f'Empresa QA {n}', cnpj=f'QA-{n}')
                db.session.add(company); db.session.flush(); self.companies.append(company.id)
                for site in sites:
                    db.session.add(CompanySite(company_id=company.id, site_id=site.id, status='approved'))
                db.session.add(CompanyUser(company_id=company.id, user_id=user.id, name='Owner', role='owner', is_active=True, invitation_accepted=True))
            user = User(email='viewer@example.invalid', user_type='company', is_active=True); user.set_password('LocalProfile2026'); db.session.add(user); db.session.flush()
            db.session.add(CompanyUser(company_id=self.companies[0], user_id=user.id, name='Viewer', role='viewer', is_active=True, invitation_accepted=True))
            self.candidates = []
            for n in (1, 2, 3):
                user = User(email=f'candidate{n}@example.invalid', user_type='candidate', is_active=True); db.session.add(user); db.session.flush()
                candidate = Candidate(user_id=user.id, first_name='Pessoa', last_name=str(n), phone='(19) 90000-0000', professional_summary='Resumo QA', linkedin_url='https://example.invalid/linkedin', github_url='https://example.invalid/github', portfolio_url='https://example.invalid/portfolio', resume_url='/uploads/ficticio.pdf')
                db.session.add(candidate); db.session.flush(); self.candidates.append(candidate.id)
                db.session.add(CandidateSite(candidate_id=candidate.id, site_id=self.site_id if n != 3 else self.other_site_id, is_active=True, is_discoverable=True))
                db.session.add_all([
                    Experience(candidate_id=candidate.id, job_title='Consultora SAP', company_name='Empresa anterior', start_date=date(2022,3,1), is_current_job=True, description='Detalhes experiência'),
                    Education(candidate_id=candidate.id, degree_name='MBA', major='Gestão', institution_name='FGV'),
                    Certification(candidate_id=candidate.id, name='Certificado QA', issuing_organization='SAP', credential_url='https://example.invalid/credencial'),
                    Project(candidate_id=candidate.id, name='Projeto QA', description='Projeto detalhado'),
                    Language(candidate_id=candidate.id, name='Inglês', proficiency='advanced'),
                ])
            db.session.add(CandidateSite(candidate_id=self.candidates[0], site_id=self.other_site_id, is_active=True, is_discoverable=True))
            skill=Skill(name='SAP'); db.session.add(skill); db.session.flush()
            db.session.add(CandidateSkill(candidate_id=self.candidates[0], skill_id=skill.id))
            self.application_ids=[]
            for n, company_id, candidate_id, site_id in ((1,self.companies[0],self.candidates[0],self.site_id),(2,self.companies[0],self.candidates[0],self.site_id),(3,self.companies[1],self.candidates[0],self.site_id),(4,self.companies[0],self.candidates[0],self.other_site_id)):
                job=Job(company_id=company_id, site_id=site_id, title=f'Vaga QA {n}', description='QA', status='active'); db.session.add(job); db.session.flush()
                application=Application(job_id=job.id,candidate_id=candidate_id,site_id=site_id,status='applied',applied_at=datetime(2026,11,20+n)); db.session.add(application); db.session.flush(); self.application_ids.append(application.id)
            db.session.commit()

    def headers(self, user='owner1', prefix='/br'):
        base={'Host':'127.0.0.1:5000','X-Regional-Host':'jobs.portalerp.com','X-Regional-Prefix':prefix}
        if (user,prefix) in self.tokens:
            return {**base,'Authorization':'Bearer '+self.tokens[(user,prefix)]}
        response=self.client.post('/api/auth/login/company',headers=base,json={'email':user+'@example.invalid','password':'LocalProfile2026'})
        self.assertEqual(response.status_code,200,response.get_json())
        self.tokens[(user,prefix)]=response.get_json()['access_token']
        return {**base,'Authorization':'Bearer '+response.get_json()['access_token']}

    def get(self, candidate=0, user='owner1', suffix='', prefix='/br'):
        return self.client.get(f'/api/candidates/{self.candidates[candidate]}{suffix}', headers=self.headers(user,prefix))

    def test_applicant_complete_dossier_and_company_site_only_applications(self):
        response=self.get(); self.assertEqual(response.status_code,200,response.get_json()); data=response.get_json()
        self.assertEqual(data['access_level'],'applicant'); self.assertTrue(data['has_resume_file'])
        self.assertEqual(data['email'],'candidate1@example.invalid'); self.assertEqual(data['phone'],'(19) 90000-0000')
        self.assertNotIn('resume_url',data)
        for field in ('experiences','educations','certifications','projects','languages','skills'):
            self.assertEqual(len(data[field]),1,field)
        for field in ('linkedin_url','github_url','portfolio_url'):
            self.assertTrue(data[field].startswith('https://'))
        self.assertEqual([x['id'] for x in data['company_applications']],self.application_ids[1::-1])
        self.assertEqual(set(data['company_applications'][0]),{'id','job_id','job_title','status','applied_at'})

    def test_discovery_projection_unchanged_except_access_level(self):
        data=self.get(candidate=1).get_json(); self.assertEqual(data['access_level'],'discovery')
        from src.routes.candidates import _public_profile
        with app.app_context():
            candidate=db.session.get(Candidate,self.candidates[1]); membership=CandidateSite.query.filter_by(candidate_id=candidate.id,site_id=self.site_id).one()
            expected=_public_profile(candidate,membership,include_resume=True)
        self.assertEqual({k:v for k,v in data.items() if k!='access_level'},expected)
        for field in ('email','phone','company_applications','has_resume_file','resume_url'):
            self.assertNotIn(field,data)

    def test_application_to_another_company_does_not_grant_access(self):
        with app.app_context():
            Application.query.filter(Application.id.in_(self.application_ids[:2])).delete(synchronize_session=False)
            db.session.commit()
        data=self.get().get_json(); self.assertEqual(data['access_level'],'discovery'); self.assertNotIn('email',data)
        self.assertEqual(self.get(suffix='/resume-file').status_code,403)
        with app.app_context():
            CandidateSite.query.filter_by(candidate_id=self.candidates[0],site_id=self.site_id).one().is_discoverable=False; db.session.commit()
        self.assertEqual(self.get().status_code,403)

    def test_other_site_candidate_is_404(self):
        self.assertEqual(self.get(candidate=2).status_code,404)
        self.assertEqual(self.get(candidate=2,suffix='/resume-file').status_code,404)

    def test_viewer_without_view_candidates_is_forbidden(self):
        self.assertEqual(self.get(user='viewer').status_code,403)
        self.assertEqual(self.get(user='viewer',suffix='/resume-file').status_code,403)

    def test_pending_company_forbidden(self):
        with app.app_context():
            CompanySite.query.filter_by(company_id=self.companies[0],site_id=self.site_id).one().status='pending'; db.session.commit()
        self.assertEqual(self.get().status_code,403)
        self.assertEqual(self.get(suffix='/resume-file').status_code,403)

    def test_download_binary_headers_and_audit_without_contact(self):
        response=self.get(suffix='/resume-file'); self.assertEqual(response.status_code,200,response.get_json())
        self.assertTrue(response.data.startswith(b'%PDF')); self.assertEqual(response.headers['Cache-Control'],'no-store')
        self.assertEqual(response.headers['X-Content-Type-Options'],'nosniff'); self.assertIn('attachment',response.headers['Content-Disposition'])
        self.assertIn('curriculo-1.pdf',response.headers['Content-Disposition'])
        response.close()
        with app.app_context():
            audit=CompanyAuditEvent.query.filter_by(event_type='candidate_resume_downloaded').one()
            self.assertEqual(audit.company_id,self.companies[0]); self.assertEqual(audit.site_id,self.site_id)
            self.assertEqual(audit.details,{'candidate_id':self.candidates[0]}); self.assertIsNone(audit.target_user_id)

    def test_download_discovery_and_other_company_forbidden_no_audit(self):
        self.assertEqual(self.get(candidate=1,suffix='/resume-file').status_code,403)
        with app.app_context():
            Application.query.filter_by(id=self.application_ids[2]).delete(); db.session.commit()
        self.assertEqual(self.get(user='owner2',suffix='/resume-file').status_code,403)
        with app.app_context():
            self.assertEqual(CompanyAuditEvent.query.filter_by(event_type='candidate_resume_downloaded').count(),0)

    def test_missing_remote_traversal_and_symlink_files_not_exposed(self):
        outside=Path(scratch.name)/'outside.pdf'; outside.write_bytes(b'PRIVATE')
        link=Path(app.config['CANDIDATE_RESUME_UPLOAD_DIR'])/'escape.pdf'; link.symlink_to(outside)
        try:
            for value in ('../outside.pdf','/uploads/../outside.pdf','/uploads/%2e%2e/outside.pdf',str(outside),'/uploads/escape.pdf','https://example.invalid/cv.pdf','//example.invalid/cv.pdf','/uploads/missing.pdf','/uploads/ficticio.pdf?x=1','/uploads/ficticio.pdf%00'):
                with self.subTest(value=value):
                    with app.app_context():
                        db.session.get(Candidate,self.candidates[0]).resume_url=value; db.session.commit()
                    self.assertFalse(self.get().get_json()['has_resume_file'])
                    self.assertEqual(self.get(suffix='/resume-file').status_code,404)
            with app.app_context():
                self.assertEqual(CompanyAuditEvent.query.filter_by(event_type='candidate_resume_downloaded').count(),0)
        finally: link.unlink()

if __name__=='__main__': unittest.main()
