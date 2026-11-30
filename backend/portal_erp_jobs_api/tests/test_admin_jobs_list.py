"""Run alone: global main uses a private tempfile SQLite, never an existing env."""
import hashlib
import io
import json
import os
import sqlite3
import tempfile
import unittest
import uuid
import zipfile
from datetime import datetime, timedelta
from unittest.mock import patch

fd, database_path = tempfile.mkstemp(prefix='jobs-admin-list-', suffix='.db')
os.close(fd)
os.environ['PYTHON_DOTENV_DISABLED'] = '1'
os.environ['SECRET_KEY'] = 'admin-list-tests-secret-key-only-at-least-32'
os.environ['JWT_SECRET_KEY'] = 'admin-list-tests-jwt-key-only-at-least-32'
os.environ['DATABASE_URL'] = 'sqlite:///' + database_path
os.environ['FLASK_ENV'] = 'testing'
os.environ['IMPORT_PREVIEW_AGENT_TOKEN_SHA256'] = ''
os.environ['ALLOW_ADMIN_SETUP'] = 'false'

from flask_jwt_extended import create_access_token, create_refresh_token
from sqlalchemy import event, select
from src.main import app
from src.config import db
from src.models import Admin, AdminSite, AdminRole, User, Site, SiteDomain, SessionFamily, Company, CompanySite, Job

HOST = 'jobs-br.invalid'
AGENT = 'jip_' + 'synthetic-testing-only-not-production' * 2
BASE = '/api/admin/importacoes'
DOCUMENT = {'empresas': [{'nome_fantasia': 'Empresa Sintética', 'cnpj': '11222333000181', 'slug': 'empresa-sintetica', 'vagas': [{'titulo': 'Analista', 'descricao': 'Texto sintético', 'cidade': 'Curitiba', 'contrato': 'clt', 'fonte': 'test', 'id_fonte': 'one'}]}]}


class AdminJobsListTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app.config.update(TESTING=True)
        cls.client = app.test_client()
    @classmethod
    def tearDownClass(cls):
        with app.app_context():
            db.session.remove();db.drop_all();db.engine.dispose()
        os.unlink(database_path)
    def setUp(self):
        with app.app_context():
            db.drop_all();db.create_all()
            self.site_ids = {}
            for code, host in (('BR', HOST), ('MX', 'jobs-mx.invalid')):
                site = Site(code=code, name=code, country_code=code, default_locale='pt-BR',
                            currency_code='BRL', timezone='America/Sao_Paulo', is_active=True)
                site.domains.append(SiteDomain(hostname=host, is_active=True, is_primary=True))
                db.session.add(site);db.session.flush();self.site_ids[code] = site.id
            self.users = {}
            for name, kind, platform, role in (
                ('platform', 'admin', True, AdminRole.SUPER_ADMIN), ('regional', 'admin', False, AdminRole.SUPER_ADMIN),
                ('lowerrole', 'admin', True, AdminRole.ADMIN), ('candidate', 'candidate', False, None),
                ('company', 'company', False, None),
            ):
                user = User(email=name+'@example.invalid', user_type=kind, is_active=True, password_hash='test-no-login')
                db.session.add(user);db.session.flush();self.users[name] = user.id
                if kind == 'admin':
                    admin = Admin(user_id=user.id, name=name, role=role, is_platform_admin=platform)
                    db.session.add(admin);db.session.flush()
                    db.session.add(AdminSite(admin_id=admin.id, site_id=self.site_ids['BR'], is_active=True))
            company = Company(user_id=self.users['company'], company_name='Empresa Sintética', cnpj='11.222.333/0001-81')
            db.session.add(company);db.session.flush();self.company_id = company.id
            db.session.add(CompanySite(company_id=company.id, site_id=self.site_ids['BR'], public_profile_slug='empresa-sintetica'))
            db.session.flush()
            for i in range(55):
                st = 'pending' if i < 30 else ('active' if i < 50 else 'archived')
                db.session.add(Job(company_id=company.id, site_id=self.site_ids['BR'], title=('Analista Ação %02d' % i), city='Curitiba',
                                   description='x', status=st, is_active=(st == 'active')))
            u2 = User(email='outra@example.invalid', user_type='company', is_active=True, password_hash='x')
            db.session.add(u2);db.session.flush()
            other = Company(user_id=u2.id, company_name='Outra Casa', cnpj='99.888.777/0001-00')
            db.session.add(other);db.session.flush()
            db.session.add(CompanySite(company_id=other.id, site_id=self.site_ids['BR'], public_profile_slug='outra-casa'))
            db.session.add(CompanySite(company_id=other.id, site_id=self.site_ids['MX'], public_profile_slug='outra-casa'))
            db.session.flush()
            db.session.add(Job(company_id=other.id, site_id=self.site_ids['BR'], title='Gerente', description='x', status='pending', is_active=False))
            db.session.add(Job(company_id=other.id, site_id=self.site_ids['MX'], title='Vaga MX', description='x', status='pending', is_active=False))
            db.session.commit()
        self.headers, self.family_id = self.token('platform')

    def token(self, name, code='BR', host=HOST, claims=None, refresh=False, expired=False):
        with app.app_context():
            user = db.session.get(User, self.users[name])
            family_id = str(uuid.uuid4())
            payload = {'family_id': family_id, 'site_id': self.site_ids[code], 'site_code': code, 'user_type': user.user_type}
            payload.update(claims or {})
            family = SessionFamily(user_id=user.id, site_id=self.site_ids[code], family_id=family_id,
                                   current_refresh_jti=str(uuid.uuid4()), expires_at=datetime.utcnow()+timedelta(days=1))
            db.session.add(family);db.session.commit()
            maker = create_refresh_token if refresh else create_access_token
            token = maker(identity=str(user.id), additional_claims=payload,
                          expires_delta=timedelta(seconds=-1) if expired else timedelta(minutes=10))
        return {'Host': host, 'Authorization': 'Bearer '+token}, family_id


    def get(self, qs=''):
        return self.client.get('/api/admin/jobs'+qs, headers=self.headers)
    def test_pagination_total_and_counts(self):
        r = self.get('?page=2&per_page=20'); d = r.get_json()
        self.assertEqual(r.status_code, 200, d)
        self.assertEqual((d['total'], d['pages'], d['current_page'], len(d['jobs'])), (56, 3, 2, 20))
        self.assertEqual(d['status_counts'], {'all': 56, 'pending': 31, 'active': 20, 'archived': 5})
    def test_last_page_and_no_overlap(self):
        ids = []
        for p in (1, 2, 3):
            ids += [j['id'] for j in self.get('?per_page=20&page=%d' % p).get_json()['jobs']]
        self.assertEqual(len(ids), 56); self.assertEqual(len(set(ids)), 56)
    def test_status_filters(self):
        self.assertEqual(self.get('?status=pending').get_json()['total'], 31)
        self.assertEqual(self.get('?status=active').get_json()['total'], 20)
        self.assertEqual(self.get('?status=inactive').get_json()['total'], 36)
        self.assertEqual(self.get('?status=all').get_json()['total'], 56)
        self.assertEqual(self.get('?status=bogus').status_code, 400)
    def test_search_server_side_accent_insensitive_and_counts(self):
        d = self.get('?q=acao&status=pending').get_json()
        self.assertEqual(d['total'], 30)
        d = self.get('?q=outra casa').get_json()
        self.assertEqual(d['total'], 1); self.assertEqual(d['status_counts']['all'], 1)
        self.assertEqual(self.get('?q=%25').get_json()['total'], 0)
    def test_site_isolation_and_limits(self):
        self.assertEqual(self.get('?q=MX').get_json()['total'], 0)
        self.assertEqual(self.get('?per_page=1000').get_json()['per_page'], 100)
        self.assertEqual(self.get('?page=0').status_code, 400)
    def test_requires_admin(self):
        self.assertEqual(self.client.get('/api/admin/jobs', headers={'Host': HOST}).status_code, 401)
if __name__ == '__main__':
    unittest.main()
