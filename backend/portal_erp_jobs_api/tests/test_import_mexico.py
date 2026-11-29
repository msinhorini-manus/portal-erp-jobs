"""Importer outside Brazil (MX): optional tax id, per-country slug identity, strict isolation."""
import unittest, uuid
from datetime import datetime, timedelta
import test_import_execution as fx
from test_import_execution import (app, db, hashlib, create_access_token, Admin, AdminSite, Company, CompanySite,
                                   Job, ImportJobSource, SessionFamily, User, documento, empresa, vaga, BASE)

MX_HOST = 'jobs-mx.invalid'


class MexicoImport(fx.ImportExecutionTests):
    def setUp(self):
        super().setUp()
        with app.app_context():
            mx = db.session.get(__import__('src.models', fromlist=['Site']).Site, self.site_ids['MX'])
            mx.currency_code, mx.default_locale, mx.name = 'MXN', 'es-MX', 'México'
            from src.models.site import SiteDomain
            admin = Admin.query.filter_by(user_id=self.users['platform']).one()
            db.session.add(AdminSite(admin_id=admin.id, site_id=self.site_ids['MX'], is_active=True))
            user = User(email='mx-empresa@example.invalid', user_type='company', is_active=True, password_hash='x')
            db.session.add(user); db.session.flush()
            c = Company(user_id=user.id, company_name='Empresa MX')  # no tax id at all
            db.session.add(c); db.session.flush()
            self.mx_company = c.id
            db.session.add(CompanySite(company_id=c.id, site_id=self.site_ids['MX'], public_profile_slug='empresa-mx',
                                       status='approved', max_active_jobs=1))
            db.session.commit()
        self.mx = self.mx_token()

    def mx_token(self):
        with app.app_context():
            user = db.session.get(User, self.users['platform'])
            fam = str(uuid.uuid4())
            db.session.add(SessionFamily(user_id=user.id, site_id=self.site_ids['MX'], family_id=fam,
                                         current_refresh_jti=str(uuid.uuid4()), expires_at=datetime.utcnow() + timedelta(days=1)))
            db.session.commit()
            tok = create_access_token(identity=str(user.id), additional_claims={
                'family_id': fam, 'site_id': self.site_ids['MX'], 'site_code': 'MX', 'user_type': 'admin'})
        return {'Host': MX_HOST, 'Authorization': 'Bearer ' + tok}

    def doc(self, **cad):
        c = empresa([vaga(empresa='Empresa MX', cidade='Ciudad de México', uf='CDMX', titulo='Analista de Soporte')],
                    nome_fantasia='Empresa MX', cnpj=None, slug='empresa-mx')
        c['cadastro'].update(cad)
        return documento(c)

    def test_mx_capabilities_and_preview_without_tax_id(self):
        caps = self.client.get(BASE + '/capabilities', headers=self.mx)
        self.assertEqual((caps.status_code, caps.get_json()['country_code']), (200, 'MX'))
        r = self.client.post(BASE + '/preview', data=self.doc(), content_type='application/json', headers=self.mx)
        body = r.get_json()
        self.assertEqual((r.status_code, body['country_code']), (200, 'MX'), body)
        codes = [m.get('code') for i in body['items'] for m in i['messages']]
        self.assertNotIn('missing_cnpj', str(body)); self.assertEqual(body['totals']['error'], 0, body)

    def test_mx_import_creates_inactive_job_in_mx_only(self):
        r = self.client.post(BASE + '/confirm?preview_id=' + self.client.post(
            BASE + '/preview', data=self.doc(), content_type='application/json', headers=self.mx).get_json()['preview_id'],
            data=self.doc(), content_type='application/json', headers=self.mx)
        self.assertEqual(r.status_code, 201, r.get_json())
        with app.app_context():
            job = Job.query.filter_by(company_id=self.mx_company).one()
            self.assertEqual((job.site_id, job.salary_currency, job.country, job.is_active, job.status),
                             (self.site_ids['MX'], 'MXN', 'México', False, 'pending'))
            self.assertEqual(Job.query.filter_by(site_id=self.site_ids['BR']).count(), 0)

    def test_mx_cannot_reach_brazilian_company_and_br_cannot_reach_mx(self):
        # same document pointing at a BR company slug on the MX host: not found, nothing written
        r = self.client.post(BASE + '/plan', data=self.doc(slug='empresa-a'), content_type='application/json', headers=self.mx)
        self.assertEqual(r.get_json()['importable'], 0, r.get_json())
        r = self.client.post(BASE + '/plan', data=self.doc(), content_type='application/json', headers=self.headers)
        self.assertEqual(r.get_json()['importable'], 0, r.get_json())
        with app.app_context():
            self.assertEqual(Job.query.count(), 0)

    def test_mx_invalid_tax_id_rejected_but_valid_accepted(self):
        bad = self.client.post(BASE + '/preview', data=self.doc(cnpj='12'), content_type='application/json', headers=self.mx).get_json()
        self.assertGreaterEqual(bad['totals']['error'], 1)
        ok = self.client.post(BASE + '/preview', data=self.doc(cnpj='XAXX010101000'), content_type='application/json', headers=self.mx).get_json()
        self.assertEqual(ok['totals']['error'], 0, ok)

    def test_br_still_requires_valid_cnpj(self):
        r = self.client.post(BASE + '/preview', data=documento(empresa([vaga()], cnpj='12345678000100')),
                             content_type='application/json', headers=self.headers).get_json()
        self.assertGreaterEqual(r['totals']['error'], 1)
        self.assertEqual(r['country_code'], 'BR')


for _n in [n for n in dir(fx.ImportExecutionTests) if n.startswith('test_') and n not in MexicoImport.__dict__]:
    setattr(MexicoImport, _n, None)  # run only the MX cases, not the inherited BR suite
if __name__ == '__main__':
    unittest.main()
