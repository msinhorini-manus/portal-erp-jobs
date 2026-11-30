"""MX importer end-to-end, offline, synthetic tempfile SQLite only.

Run alone: PYTHONDONTWRITEBYTECODE=1 PYTHON_DOTENV_DISABLED=1 \
  PYTHONPATH=.:tests python tests/test_import_mexico_flow.py
No services/routes/models are mocked or changed; real JWT SessionFamily guards.
"""
import csv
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

_workspace = tempfile.TemporaryDirectory(prefix='jobs-import-mx-flow-')
database_path = os.path.join(_workspace.name, 'synthetic.db')
os.environ.update({
    'PYTHON_DOTENV_DISABLED': '1',
    'SECRET_KEY': 'mx-flow-synthetic-secret-key-only-at-least-32',
    'JWT_SECRET_KEY': 'mx-flow-synthetic-jwt-key-only-at-least-32',
    'DATABASE_URL': 'sqlite:///' + database_path,
    'FLASK_ENV': 'testing',
    'ALLOW_ADMIN_SETUP': 'false',
    'EMAIL_EVENTS_ENABLED': 'false',
    'EMAIL_PROVIDER': '',
    'IMPORT_PREVIEW_AGENT_TOKEN_SHA256': '',
})

from flask_jwt_extended import create_access_token
from src.config import db
from src.main import app
from src.models import (
    Admin, AdminRole, AdminSite, Company, CompanySite, ImportBatch,
    ImportJobSource, Job, SessionFamily, Site, SiteDomain, SiteLocale, User,
)
from src.routes.admin_imports import import_rate_limiter
from src.services.import_preview_files import CATALOG_COLUMNS, MAX_FILE_BYTES

BASE = '/api/admin/importacoes'
BR_HOST = 'jobs-br.invalid'
MX_HOST = 'jobs-mx.invalid'
REGIONAL_HOST = 'regional.invalid'
AGENT = 'jip_' + 'synthetic-mx-flow-only-never-production' * 2


def document(*, code='MX', source_id='mx-1', description='Descripción sintética de la vacante.',
             slug='empresa-compartida', extra=None):
    row = {
        'titulo': 'Analista de Soporte' if code == 'MX' else 'Analista de Suporte',
        'empresa': 'Empresa Sintética ' + code,
        'cidade': 'Ciudad de México' if code == 'MX' else 'Salvador',
        'uf': 'CDMX' if code == 'MX' else 'BA',
        'senioridade': 'pleno', 'modalidade': 'remote', 'contrato': 'clt',
        'fonte': 'synthetic', 'id_fonte': source_id,
    }
    if description is not None:
        row['descricao'] = description
    payload = {'empresas': [{
        'cadastro': {'nome_fantasia': 'Empresa Sintética ' + code, 'slug': slug},
        'vagas': [row],
    }]}
    payload.update(extra or {})
    return json.dumps(payload, ensure_ascii=False).encode()


def zip_document(data):
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('empresas.json', data)
    return output.getvalue()


def csv_document(*, description='Descripción sintética de CSV.'):
    fields = list(CATALOG_COLUMNS) + ['descricao']
    row = {key: '' for key in fields}
    row.update(fonte='synthetic', id_fonte='csv-1', titulo='Analista de Soporte',
               empresa='Empresa Sintética MX', cidade='Ciudad de México', uf='CDMX',
               modalidade='remote', contrato='clt', senioridade='pleno', descricao=description)
    output = io.StringIO(newline='')
    writer = csv.DictWriter(output, fieldnames=fields)
    writer.writeheader()
    writer.writerow(row)
    return output.getvalue().encode()


class MexicoImportFlowTests(unittest.TestCase):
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
        _workspace.cleanup()
        print('CLEANUP: synthetic SQLite and input fixtures discarded; no server/ports used.')

    def setUp(self):
        import_rate_limiter.clear()
        app.config.update(
            IMPORT_EXECUTION_ENABLED=True, IMPORT_EXECUTION_MAX_JOBS=200,
            IMPORT_PREVIEW_AGENT_TOKEN_SHA256='', IMPORT_PREVIEW_REQUEST_RATE_LIMIT=1000,
            IMPORT_PREVIEW_UPLOAD_RATE_LIMIT=1000, IMPORT_EXECUTION_RATE_LIMIT=1000,
            EMAIL_EVENTS_ENABLED=False, EMAIL_PROVIDER='',
        )
        with app.app_context():
            self.assertEqual(db.engine.url.database, database_path)
            db.drop_all()
            db.create_all()
            self.site_ids, self.company_ids, self.users = {}, {}, {}
            self.admin_ids = {}
            for code, host, locale, currency, zone, active in (
                ('BR', BR_HOST, 'pt-BR', 'BRL', 'America/Sao_Paulo', True),
                ('MX', MX_HOST, 'es-MX', 'MXN', 'America/Mexico_City', False),
            ):
                site = Site(code=code, name='México' if code == 'MX' else 'Brasil',
                            country_code=code, default_locale=locale, currency_code=currency,
                            timezone=zone, canonical_origin='https://' + host, is_active=active)
                site.domains.append(SiteDomain(hostname=host, is_primary=True, is_active=True))
                site.domains.append(SiteDomain(hostname=REGIONAL_HOST, url_prefix='/' + code.lower(),
                                               is_primary=False, is_active=True))
                site.locales.append(SiteLocale(locale=locale, is_default=True, is_active=True))
                db.session.add(site)
                db.session.flush()
                self.site_ids[code] = site.id
            for name, platform, assigned in (
                ('platform', True, ('BR', 'MX')),
                ('regional', False, ('BR', 'MX')),
                ('unassigned', True, ('BR',)),
            ):
                user = User(email=name + '@example.invalid', user_type='admin', is_active=True,
                            password_hash='synthetic-no-login')
                db.session.add(user)
                db.session.flush()
                self.users[name] = user.id
                admin = Admin(user_id=user.id, name=name, role=AdminRole.SUPER_ADMIN,
                              is_platform_admin=platform)
                admin.set_role(AdminRole.SUPER_ADMIN)
                db.session.add(admin)
                db.session.flush()
                self.admin_ids[name] = admin.id
                for code in assigned:
                    db.session.add(AdminSite(admin_id=admin.id, site_id=self.site_ids[code], is_active=True))
            # Intentionally the SAME slug in both countries, different companies, no tax id.
            for code in ('BR', 'MX'):
                user = User(email='company-' + code.lower() + '@example.invalid', user_type='company',
                            is_active=True, password_hash='synthetic-no-login')
                db.session.add(user)
                db.session.flush()
                company = Company(user_id=user.id, company_name='Empresa Sintética ' + code, cnpj=None)
                db.session.add(company)
                db.session.flush()
                self.company_ids[code] = company.id
                db.session.add(CompanySite(company_id=company.id, site_id=self.site_ids[code],
                                           public_profile_slug='empresa-compartida', status='approved',
                                           max_active_jobs=1))
            db.session.flush()
            sentinel = Job(company_id=self.company_ids['BR'], site_id=self.site_ids['BR'],
                           title='Sentinela BR sintética', description='Não alterar esta vaga sintética.',
                           country='Brasil', salary_currency='BRL', status='active', is_active=True)
            db.session.add(sentinel)
            db.session.commit()
            self.sentinel_id = sentinel.id
        self.mx = self.token('MX')
        self.br = self.token('BR')

    def token(self, code, actor='platform'):
        with app.app_context():
            family_id = str(uuid.uuid4())
            user = db.session.get(User, self.users[actor])
            db.session.add(SessionFamily(user_id=user.id, site_id=self.site_ids[code],
                                         family_id=family_id, current_refresh_jti=str(uuid.uuid4()),
                                         expires_at=datetime.utcnow() + timedelta(days=1)))
            db.session.commit()
            access = create_access_token(identity=str(user.id), additional_claims={
                'family_id': family_id, 'site_id': self.site_ids[code], 'site_code': code,
                'user_type': 'admin', 'admin_id': self.admin_ids[actor],
            })
        return {'Host': MX_HOST if code == 'MX' else BR_HOST, 'Authorization': 'Bearer ' + access}

    def snapshot(self):
        with sqlite3.connect(database_path) as connection:
            tables = connection.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").fetchall()
            return [(name, connection.execute('SELECT * FROM "' + name + '" ORDER BY rowid').fetchall())
                    for name, in tables]

    def br_jobs(self):
        with sqlite3.connect(database_path) as connection:
            return connection.execute('SELECT * FROM jobs WHERE site_id=? ORDER BY id',
                                      (self.site_ids['BR'],)).fetchall()

    def upload(self, endpoint, data, *, format_name='json', headers=None, preview_id=None):
        form = {'file': (io.BytesIO(data), 'synthetic.' + format_name)}
        if preview_id is not None:
            form['preview_id'] = preview_id
        response = self.client.post(BASE + '/' + endpoint, data=form, content_type='multipart/form-data',
                                    headers=headers or self.mx)
        # Werkzeug may spool the constructed >500 KiB request envelope to disk;
        # it is test-owned, not the app's parsed FileStorage, so close it explicitly.
        response.request.input_stream.close()
        return response

    def raw(self, endpoint, data, *, headers=None, preview_id=None):
        suffix = '?preview_id=' + preview_id if preview_id is not None else ''
        return self.client.post(BASE + '/' + endpoint + suffix, data=data,
                                content_type='application/json', headers=headers or self.mx)

    def assert_status(self, response, status):
        self.assertEqual(response.status_code, status, response.get_json())
        self.assertEqual(response.headers.get('Cache-Control'), 'no-store')
        self.assertEqual(response.headers.get('X-Content-Type-Options'), 'nosniff')
        return response.get_json()

    def create_batch(self, *, code='MX', source_id='mx-1', format_name='json'):
        headers = self.mx if code == 'MX' else self.br
        data = document(code=code, source_id=source_id)
        if format_name == 'zip':
            data = zip_document(data)
        preview = self.assert_status(self.upload('preview', data, format_name=format_name, headers=headers), 200)
        confirmed = self.assert_status(self.upload('confirm', data, format_name=format_name, headers=headers,
                                                  preview_id=preview['preview_id']), 201)
        return data, preview, confirmed

    def test_01_capabilities_and_three_upload_formats_are_mx_without_writes(self):
        before = self.snapshot()
        caps = self.assert_status(self.client.get(BASE + '/capabilities', headers=self.mx), 200)
        self.assertEqual(caps['country_code'], 'MX')
        self.assertTrue(caps['execution_enabled'])
        self.assertEqual(caps['actor'], 'platform_admin')
        self.assertEqual(caps['formats'], ['json', 'csv', 'zip'])
        self.assertEqual(caps['max_file_bytes'], 50 * 1024 * 1024)
        for format_name, data in (('json', document()), ('zip', zip_document(document())),
                                  ('csv', csv_document())):
            with self.subTest(format=format_name):
                body = self.assert_status(self.upload('preview', data, format_name=format_name), 200)
                self.assertEqual(body['country_code'], 'MX')
                self.assertEqual(body['totals']['error'], 0, body)
                self.assertEqual(body['totals']['jobs'], 1)
                self.assertNotIn('missing_cnpj', json.dumps(body))
                self.assertTrue(body['dry_run'])
        self.assertEqual(self.snapshot(), before)
        # MX remains closed to unauthenticated public requests.
        self.assertEqual(self.client.get('/api/jobs/', headers={'Host': MX_HOST}).status_code, 404)

    def test_02_plan_confirm_slug_without_rfc_pending_mx_and_repeat_idempotency(self):
        for format_name in ('json', 'zip'):
            with self.subTest(format=format_name):
                data = document(source_id='mx-' + format_name)
                if format_name == 'zip':
                    data = zip_document(data)
                before, br_before = self.snapshot(), self.br_jobs()
                planned = self.assert_status(self.upload('plan', data, format_name=format_name), 200)
                self.assertEqual(planned['country_code'], 'MX')
                self.assertEqual((planned['importable'], planned['skipped']), (1, 0))
                self.assertEqual(planned['rows'][0]['reason'], 'ready')
                self.assertEqual(self.snapshot(), before)
                body = self.assert_status(self.upload('confirm', data, format_name=format_name,
                                                       preview_id=planned['preview_id']), 201)
                self.assertEqual((body['created'], body['skipped'], body['status']), (1, 0, 'applied'))
                with app.app_context():
                    source = ImportJobSource.query.filter_by(site_id=self.site_ids['MX'],
                                                              source_id='mx-' + format_name).one()
                    job = db.session.get(Job, source.job_id)
                    self.assertEqual((job.company_id, job.site_id, job.status, job.is_active,
                                      job.salary_currency, job.country),
                                     (self.company_ids['MX'], self.site_ids['MX'], 'pending', False, 'MXN', 'México'))
                    self.assertIsNone(db.session.get(Company, self.company_ids['MX']).cnpj)
                    self.assertEqual((job.area, job.area_id, len(job.skills)), (None, None, 0))
                    self.assertTrue(job.public_title_slug and job.public_company_slug)
                after = self.snapshot()
                again = self.assert_status(self.upload('confirm', data, format_name=format_name,
                                                       preview_id=planned['preview_id']), 422)
                self.assertEqual(again['code'], 'import_nothing_to_create')
                self.assertEqual(self.snapshot(), after)
                replanned = self.assert_status(self.upload('plan', data, format_name=format_name), 200)
                self.assertEqual((replanned['importable'], replanned['rows'][0]['reason']), (0, 'already_imported'))
                self.assertEqual(self.br_jobs(), br_before)

    def test_03_history_and_revert_never_cross_country(self):
        _, _, br_batch = self.create_batch(code='BR', source_id='same-external-key')
        _, _, mx_batch = self.create_batch(code='MX', source_id='same-external-key')
        for current, own, other in ((self.mx, mx_batch, br_batch), (self.br, br_batch, mx_batch)):
            history = self.assert_status(self.client.get(BASE + '/batches', headers=current), 200)['batches']
            self.assertEqual([batch['batch_id'] for batch in history], [own['batch_id']])
            before = self.snapshot()
            response = self.assert_status(self.client.post(
                f"{BASE}/batches/{other['batch_id']}/revert", headers=current), 404)
            self.assertEqual(response['code'], 'import_batch_not_found')
            self.assertEqual(self.snapshot(), before)
        br_before = self.br_jobs()
        reverted = self.assert_status(self.client.post(
            f"{BASE}/batches/{mx_batch['batch_id']}/revert", headers=self.mx), 200)
        self.assertEqual((reverted['archived'], reverted['kept_published']), (1, 0))
        self.assertEqual(self.br_jobs(), br_before)
        self.assert_status(self.client.post(f"{BASE}/batches/{mx_batch['batch_id']}/revert", headers=self.mx), 409)

    def test_04_preview_agent_stays_br_only_and_cannot_execute(self):
        app.config['IMPORT_PREVIEW_AGENT_TOKEN_SHA256'] = hashlib.sha256(AGENT.encode()).hexdigest()
        before = self.snapshot()
        for code, host, preview_status in (('BR', BR_HOST, 200), ('MX', MX_HOST, 404)):
            headers = {'Host': host, 'Authorization': 'Bearer ' + AGENT}
            caps = self.assert_status(self.client.get(BASE + '/capabilities', headers=headers), preview_status)
            preview = self.raw('preview', document(code=code), headers=headers)
            self.assert_status(preview, preview_status)
            if code == 'BR':
                self.assertEqual(caps['country_code'], 'BR')
                self.assertEqual(caps['actor'], 'agent')
            for endpoint in ('plan', 'confirm'):
                blocked = self.assert_status(self.raw(endpoint, document(code=code), headers=headers,
                                                       preview_id='jipreview_' + 'a' * 32), 403)
                self.assertEqual(blocked['code'], 'import_agent_confirmation_forbidden')
        self.assertEqual(self.snapshot(), before)

    def test_05_unauthorized_admin_and_missing_auth_blocked_without_writes(self):
        regional = self.token('MX', 'regional')
        regional_br = self.token('BR', 'regional')
        unassigned = self.token('MX', 'unassigned')
        before = self.snapshot()
        # Inactive MX intentionally hides itself with 404 from non-platform admins.
        for headers, expected in ((regional, 404), (regional_br, 403),
                                  (unassigned, 403), ({'Host': MX_HOST}, 401)):
            self.assert_status(self.client.get(BASE + '/capabilities', headers=headers), expected)
            for endpoint in ('preview', 'plan', 'confirm'):
                self.assert_status(self.raw(endpoint, document(), headers=headers,
                                            preview_id='jipreview_' + 'a' * 32), expected)
            self.assert_status(self.client.get(BASE + '/batches', headers=headers), expected)
            self.assert_status(self.client.post(BASE + '/batches/1/revert', headers=headers), expected)
        self.assertEqual(self.snapshot(), before)

    def test_06_missing_or_blank_description_never_writes(self):
        for description in (None, '', '   '):
            for format_name in ('json', 'zip'):
                with self.subTest(description=description, format=format_name):
                    data = document(description=description)
                    if format_name == 'zip':
                        data = zip_document(data)
                    before = self.snapshot()
                    preview = self.assert_status(self.upload('preview', data, format_name=format_name), 200)
                    self.assertIn('missing_description', [m['code'] for item in preview['items'] for m in item['messages']])
                    planned = self.assert_status(self.upload('plan', data, format_name=format_name), 200)
                    self.assertEqual((planned['importable'], planned['rows'][0]['reason']), (0, 'preview_error'))
                    rejected = self.assert_status(self.upload('confirm', data, format_name=format_name,
                                                               preview_id=planned['preview_id']), 422)
                    self.assertEqual(rejected['code'], 'import_nothing_to_create')
                    self.assertEqual(self.snapshot(), before)

    def test_07_csv_is_preview_not_name_based_company_execution(self):
        before = self.snapshot()
        for description in ('Descripción sintética.', ''):
            data = csv_document(description=description)
            planned = self.assert_status(self.upload('plan', data, format_name='csv'), 200)
            self.assertEqual(planned['country_code'], 'MX')
            self.assertEqual((planned['importable'], planned['rows'][0]['reason']), (0, 'company_identity_missing'))
            self.assert_status(self.upload('confirm', data, format_name='csv', preview_id=planned['preview_id']), 422)
        self.assertEqual(self.snapshot(), before)

    def test_08_region_only_host_or_trusted_loopback_prefix_never_payload(self):
        before = self.snapshot()
        trusted = {**self.mx, 'Host': 'localhost', 'X-Regional-Host': REGIONAL_HOST,
                   'X-Regional-Prefix': '/mx'}
        caps = self.assert_status(self.client.get(BASE + '/capabilities', headers=trusted,
                                                  environ_overrides={'REMOTE_ADDR': '127.0.0.1'}), 200)
        self.assertEqual(caps['country_code'], 'MX')
        for endpoint in ('preview', 'plan'):
            body = self.assert_status(self.raw(endpoint, document(extra={'country_code': 'BR'}), headers=trusted), 200)
            self.assertEqual(body['country_code'], 'MX')
        for key in ('site_id', 'siteId', 'site_code', 'siteCode'):
            for endpoint in ('preview', 'plan', 'confirm'):
                self.assert_status(self.raw(endpoint, document(extra={key: 'BR'}),
                                            preview_id='jipreview_' + 'a' * 32), 400)
        for headers, remote in ((trusted, '203.0.113.10'),
                                ({**trusted, 'Host': MX_HOST}, '127.0.0.1')):
            self.assert_status(self.client.get(BASE + '/capabilities', headers=headers,
                                               environ_overrides={'REMOTE_ADDR': remote}), 400)
        self.assert_status(self.client.get(BASE + '/capabilities', headers={**self.mx, 'X-Site-Id': '1'}), 400)
        self.assert_status(self.client.get(BASE + '/capabilities?site_code=BR', headers=self.mx), 400)
        self.assert_status(self.client.get(BASE + '/capabilities', headers={**self.br, 'Host': MX_HOST}), 403)
        self.assertEqual(self.snapshot(), before)

    def test_09_plan_and_confirm_above_10m_still_obey_50m_flask_contract(self):
        # Legal JSON whitespace, no fake MAX_FILE_BYTES or parser/service mock.
        raw = document(source_id='mx-above-nginx-default')
        padded = raw + b' ' * (10 * 1024 * 1024 + 1024 - len(raw))
        self.assertGreater(len(padded), 10 * 1024 * 1024)
        self.assertLess(len(padded), MAX_FILE_BYTES)
        before, br_before = self.snapshot(), self.br_jobs()
        preview = self.assert_status(self.raw('preview', padded), 200)
        planned = self.assert_status(self.raw('plan', padded), 200)
        self.assertEqual(planned['preview_id'], preview['preview_id'])
        self.assertEqual(self.snapshot(), before)
        applied = self.assert_status(self.raw('confirm', padded, preview_id=planned['preview_id']), 201)
        self.assertEqual(applied['created'], 1)
        self.assertEqual(self.br_jobs(), br_before)

    def test_10_oversized_request_envelopes_rejected_on_all_three_endpoints(self):
        # Content-Length boundary without allocating >50 MiB or processing a body.
        before = self.snapshot()
        for endpoint in ('preview', 'plan', 'confirm'):
            for mimetype, limit in (('application/json', MAX_FILE_BYTES),
                                    ('multipart/form-data; boundary=synthetic', MAX_FILE_BYTES + 1024 * 1024)):
                response = self.client.post(BASE + '/' + endpoint, data=b'', headers=self.mx,
                                            content_type=mimetype,
                                            environ_overrides={'CONTENT_LENGTH': str(limit + 1)})
                body = self.assert_status(response, 413)
                self.assertEqual(body['code'], 'import_file_too_large')
        self.assertEqual(self.snapshot(), before)

    def test_11_company_approval_and_unknown_country_slug_fail_closed(self):
        with app.app_context():
            CompanySite.query.filter_by(company_id=self.company_ids['MX'], site_id=self.site_ids['MX']).one().status = 'pending'
            db.session.commit()
        before = self.snapshot()
        for slug, expected in (('empresa-compartida', 'company_not_approved'), ('empresa-inexistente', 'company_not_found')):
            data = document(slug=slug)
            planned = self.assert_status(self.raw('plan', data), 200)
            self.assertEqual((planned['importable'], planned['rows'][0]['reason']), (0, expected))
            self.assert_status(self.raw('confirm', data, preview_id=planned['preview_id']), 422)
        self.assertEqual(self.snapshot(), before)


    def test_12_trusted_mx_prefix_confirm_ignores_client_country_and_preserves_br(self):
        trusted = {**self.mx, 'Host': '127.0.0.1', 'X-Regional-Host': REGIONAL_HOST,
                   'X-Regional-Prefix': '/mx'}
        data = document(source_id='trusted-prefix', extra={'country_code': 'BR'})
        before, br_before = self.snapshot(), self.br_jobs()
        planned = self.assert_status(self.raw('plan', data, headers=trusted), 200)
        self.assertEqual(planned['country_code'], 'MX')
        self.assertEqual(self.snapshot(), before)
        applied = self.assert_status(self.raw('confirm', data, headers=trusted,
                                              preview_id=planned['preview_id']), 201)
        self.assertEqual(applied['created'], 1)
        with app.app_context():
            source = ImportJobSource.query.filter_by(source_id='trusted-prefix').one()
            job = db.session.get(Job, source.job_id)
            self.assertEqual((job.site_id, job.country, job.salary_currency),
                             (self.site_ids['MX'], 'México', 'MXN'))
        self.assertEqual(self.br_jobs(), br_before)

    def test_13_exact_50m_multipart_file_allowed_plus_one_byte_rejected(self):
        # Real bytes and real parser, not a mocked upload limit. Padding is valid JSON.
        raw = document(source_id='exact-max-file')
        data = raw + b' ' * (MAX_FILE_BYTES - len(raw))
        self.assertEqual(len(data), 50 * 1024 * 1024)
        before, br_before = self.snapshot(), self.br_jobs()
        preview = self.assert_status(self.upload('preview', data), 200)
        planned = self.assert_status(self.upload('plan', data), 200)
        self.assertEqual(preview['preview_id'], planned['preview_id'])
        self.assertEqual(self.snapshot(), before)
        applied = self.assert_status(self.upload('confirm', data, preview_id=planned['preview_id']), 201)
        self.assertEqual(applied['created'], 1)
        self.assertEqual(self.br_jobs(), br_before)
        after = self.snapshot()
        data += b' '
        for endpoint in ('preview', 'plan', 'confirm'):
            kwargs = {'preview_id': planned['preview_id']} if endpoint == 'confirm' else {}
            body = self.assert_status(self.upload(endpoint, data, **kwargs), 413)
            self.assertEqual(body['code'], 'import_file_too_large')
        self.assertEqual(self.snapshot(), after)


if __name__ == '__main__':
    unittest.main(verbosity=2)
