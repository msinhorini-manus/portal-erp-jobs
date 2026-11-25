"""Run ALONE with the lab venv; owns a disposable SQLite DB and no network.

Do not inherit any existing test suite. All endpoint checks use real Flask GETs,
persisted JWT session families and actual SQLAlchemy queries.
"""
from collections import Counter
from datetime import datetime, timedelta, timezone
import os
import socket
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
import uuid

fd, database_path = tempfile.mkstemp(prefix='jobs-admin-applications-', suffix='.db')
os.close(fd)
os.environ['PYTHON_DOTENV_DISABLED'] = '1'
os.environ['SECRET_KEY'] = 'admin-applications-local-tests-secret-at-least-32'
os.environ['JWT_SECRET_KEY'] = 'admin-applications-local-tests-jwt-secret-at-least-32'
os.environ['DATABASE_URL'] = 'sqlite:///' + database_path
os.environ['FLASK_ENV'] = 'testing'
os.environ['EMAIL_EVENTS_ENABLED'] = 'false'
os.environ['IMPORT_EXECUTION_ENABLED'] = 'false'
os.environ['IMPORT_PREVIEW_AGENT_TOKEN_SHA256'] = ''
os.environ['ALLOW_ADMIN_SETUP'] = 'false'
os.environ['EMAIL_PROVIDER'] = ''
os.environ['MAIL_API_BASE_URL'] = ''
os.environ['MAIL_API_TOKEN'] = ''

from flask_jwt_extended import create_access_token, create_refresh_token
from sqlalchemy import event
from src.config import db
from src.main import app
from src.models import (
    Admin, AdminPermission, AdminRole, AdminSite, Candidate, CandidateSite,
    Company, CompanySite, CompanyUser, Job, SessionFamily, Site, SiteDomain, User,
)
from src.models.admin import DEFAULT_PERMISSIONS
from src.models.application import Application, ApplicationStatus, ApplicationStatusEvent

BASE = '/api/admin/applications'
BR_HOST = 'jobs-applications-br.invalid'
US_HOST = 'jobs-applications-us.invalid'
ITEM_KEYS = {'id', 'applied_at', 'status', 'candidate', 'job', 'company'}
HISTORY_KEYS = {'id', 'from_status', 'to_status', 'actor_role', 'changed_at'}


class AdminApplicationsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        app.config.update(TESTING=True, EMAIL_EVENTS_ENABLED=False, IMPORT_EXECUTION_ENABLED=False)
        cls.client = app.test_client()
        # Fail closed if an unexpected code path attempts a network operation.
        cls.no_network = patch.object(socket.socket, 'connect', side_effect=AssertionError('Network prohibited in local tests'))
        cls.no_network.start()

    @classmethod
    def tearDownClass(cls):
        with app.app_context():
            db.session.remove()
            db.drop_all()
            db.engine.dispose()
        cls.no_network.stop()
        os.unlink(database_path)

    def setUp(self):
        with app.app_context():
            db.drop_all()
            db.create_all()
            self.site_ids = {}
            for code, host, locale, zone in (
                ('BR', BR_HOST, 'pt-BR', 'America/Sao_Paulo'),
                ('US', US_HOST, 'en-US', 'America/New_York'),
            ):
                site = Site(code=code, country_code=code, name=code, default_locale=locale,
                            timezone=zone, currency_code='BRL' if code == 'BR' else 'USD', is_active=True)
                site.domains.append(SiteDomain(hostname=host, is_active=True, is_primary=True))
                db.session.add(site)
                db.session.flush()
                self.site_ids[code] = site.id
            self.users = {}
            self.admin_ids = {}
            for name, kind, role, platform, code in (
                ('super', 'admin', AdminRole.SUPER_ADMIN, False, 'BR'),
                ('platform', 'admin', AdminRole.SUPER_ADMIN, True, 'BR'),
                ('admin', 'admin', AdminRole.ADMIN, False, 'BR'),
                ('mod', 'admin', AdminRole.MODERATOR, False, 'BR'),
                ('foreign_admin', 'admin', AdminRole.SUPER_ADMIN, False, 'US'),
                ('owner', 'company', None, False, 'BR'),
                ('other_owner', 'company', None, False, 'BR'),
                ('foreign_owner', 'company', None, False, 'US'),
            ):
                user = User(email=name + '@example.invalid', user_type=kind, is_active=True, password_hash='local-test-no-login')
                db.session.add(user)
                db.session.flush()
                self.users[name] = user.id
                if role:
                    admin = Admin(user_id=user.id, name=name, role=role, is_platform_admin=platform)
                    admin.set_role(role)
                    db.session.add(admin)
                    db.session.flush()
                    self.admin_ids[name] = admin.id
                    db.session.add(AdminSite(admin_id=admin.id, site_id=self.site_ids[code], is_active=True))
            self.company_ids = {}
            for name, global_name, display, code in (
                ('owner', 'Empresa Global Azul', 'Empresa Regional Verde', 'BR'),
                ('other_owner', 'Empresa Segunda', None, 'BR'),
                ('foreign_owner', 'Foreign Secret Company', 'Foreign Secret Regional', 'US'),
            ):
                company = Company(user_id=self.users[name], company_name=global_name, phone='private-company-phone')
                db.session.add(company)
                db.session.flush()
                self.company_ids[name] = company.id
                db.session.add(CompanySite(company_id=company.id, site_id=self.site_ids[code], display_name=display,
                                           application_contact_email='private-contact@example.invalid'))
                db.session.add(CompanyUser(company_id=company.id, user_id=self.users[name], name=name,
                                           role='owner', is_active=True, invitation_accepted=True))
            db.session.flush()
            # A different regional name must neither duplicate rows nor match BR search.
            db.session.add(CompanySite(company_id=self.company_ids['owner'], site_id=self.site_ids['US'], display_name='Foreign Only Alias'))
            db.session.flush()
            self.job_ids = {}
            for name, title, code in (
                ('owner', 'Analista de Integração', 'BR'),
                ('other_owner', 'Gerente de Sistemas', 'BR'),
                ('foreign_owner', 'Foreign Secret Vacancy', 'US'),
            ):
                job = Job(company_id=self.company_ids[name], site_id=self.site_ids[code], title=title,
                          description='PRIVATE JOB DESCRIPTION', is_active=True, status='active')
                db.session.add(job)
                db.session.flush()
                self.job_ids[name] = job.id
            self.candidate_ids = []
            self.application_ids = []
            self.expected_counts = dict.fromkeys(ApplicationStatus.ALL, 0)
            for index in range(55):
                user = User(email=f'private-candidate-{index}@example.invalid', user_type='candidate',
                            is_active=True, password_hash='local-test-no-login', reset_token='PRIVATE RESET TOKEN')
                db.session.add(user)
                db.session.flush()
                candidate = Candidate(user_id=user.id, first_name='Ana', last_name=f'Ação {index:03}',
                                      phone='private-candidate-phone', resume_url='PRIVATE CV TOKEN',
                                      professional_summary='PRIVATE DOSSIER')
                db.session.add(candidate)
                db.session.flush()
                self.candidate_ids.append(candidate.id)
                if index == 0:
                    self.users['candidate'] = user.id
                db.session.add(CandidateSite(candidate_id=candidate.id, site_id=self.site_ids['BR'], is_active=True))
                db.session.flush()
                status = ApplicationStatus.ALL[index % len(ApplicationStatus.ALL)]
                self.expected_counts[status] += 1
                application = Application(candidate_id=candidate.id, job_id=self.job_ids['owner' if index < 50 else 'other_owner'],
                                          site_id=self.site_ids['BR'], status=status, applied_at=datetime(2026, 11, 25, 12),
                                          updated_at=datetime(2026, 11, 25, 13, 1, 2, 345678))
                db.session.add(application)
                db.session.flush()
                self.application_ids.append(application.id)
            # One valid foreign application, sharing the same global candidate.
            db.session.add(CandidateSite(candidate_id=self.candidate_ids[0], site_id=self.site_ids['US'], is_active=True))
            db.session.flush()
            foreign = Application(candidate_id=self.candidate_ids[0], job_id=self.job_ids['foreign_owner'],
                                  site_id=self.site_ids['US'], status='applied', applied_at=datetime(2026, 11, 26, 12))
            db.session.add(foreign)
            db.session.flush()
            self.foreign_application_id = foreign.id
            user = User(email='foreign-only-candidate@example.invalid', user_type='candidate', is_active=True, password_hash='x')
            db.session.add(user)
            db.session.flush()
            candidate = Candidate(user_id=user.id, first_name='Foreign', last_name='Secret Candidate')
            db.session.add(candidate)
            db.session.flush()
            self.foreign_candidate_id = candidate.id
            db.session.add(CandidateSite(candidate_id=candidate.id, site_id=self.site_ids['US']))
            self.history_ids = []
            for old, new, changed in (
                (None, 'applied', datetime(2026, 11, 25, 12)),
                ('applied', 'reviewing', datetime(2026, 11, 25, 13)),
                ('reviewing', 'interview', datetime(2026, 11, 25, 13)),
            ):
                history = ApplicationStatusEvent(application_id=self.application_ids[2], from_status=old, to_status=new,
                                                 actor_user_id=self.users['owner'], actor_role='owner', changed_at=changed,
                                                 reason='PRIVATE HISTORY NOTE private@example.invalid PRIVATE TOKEN')
                db.session.add(history)
                db.session.flush()
                self.history_ids.append(history.id)
            db.session.commit()
        self.headers = self.token('super')

    def token(self, name, code='BR', *, refresh=False, expired=False, missing_site=False):
        with app.app_context():
            user = db.session.get(User, self.users[name])
            family_id = str(uuid.uuid4())
            claims = {'family_id': family_id, 'site_id': self.site_ids[code], 'site_code': code, 'user_type': user.user_type}
            if user.user_type == 'company':
                claims['company_id'] = self.company_ids[name]
            if missing_site:
                claims.pop('site_id')
            db.session.add(SessionFamily(user_id=user.id, site_id=self.site_ids[code], family_id=family_id,
                                         current_refresh_jti=str(uuid.uuid4()), expires_at=datetime.utcnow() + timedelta(days=1)))
            db.session.commit()
            maker = create_refresh_token if refresh else create_access_token
            token = maker(identity=str(user.id), additional_claims=claims,
                          expires_delta=timedelta(seconds=-1) if expired else timedelta(minutes=10))
        return {'Host': BR_HOST if code == 'BR' else US_HOST, 'Authorization': 'Bearer ' + token}

    def get(self, params=None, *, detail=None, headers=None):
        return self.client.get(BASE + (f'/{detail}' if detail is not None else ''), query_string=params,
                               headers=self.headers if headers is None else headers)

    def listing(self, params=None, headers=None):
        response = self.get(params, headers=headers)
        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        return response.get_json()

    def assert_minimal(self, item, detail=False):
        self.assertEqual(set(item), ITEM_KEYS | ({'updated_at', 'history'} if detail else set()))
        self.assertEqual(set(item['candidate']), {'id', 'name'})
        self.assertEqual(set(item['job']), {'id', 'title'})
        self.assertEqual(set(item['company']), {'id', 'name'})
        self.assertTrue(item['applied_at'].endswith('Z'))
        if detail:
            self.assertTrue(item['updated_at'].endswith('Z'))
            for history in item['history']:
                self.assertEqual(set(history), HISTORY_KEYS)
                self.assertTrue(history['changed_at'].endswith('Z'))

    def raw(self, sql, values=()):
        # Only the disposable fixture: emulate legacy inconsistent rows. Runtime
        # API must fail closed even when historical DB constraints were absent.
        with sqlite3.connect(database_path) as connection:
            connection.execute('PRAGMA foreign_keys=OFF')
            result = connection.execute(sql, values)
            connection.commit()
            return result.lastrowid

    def test_list_exact_schema_default_pagination_and_regional_name(self):
        body = self.listing()
        self.assertEqual(set(body), {'items', 'total', 'page', 'pages', 'per_page', 'status_counts', 'site'})
        self.assertEqual((body['total'], body['page'], body['pages'], body['per_page'], len(body['items'])), (55, 1, 3, 25, 25))
        self.assertEqual(body['site'], {'code': 'BR', 'timezone': 'America/Sao_Paulo', 'locale': 'pt-BR'})
        self.assertEqual(body['status_counts'], self.expected_counts)
        for item in body['items']:
            self.assert_minimal(item)
        regional = next(item for item in body['items'] if item['company']['id'] == self.company_ids['owner'])
        fallback = next(item for item in body['items'] if item['company']['id'] == self.company_ids['other_owner'])
        self.assertEqual(regional['company']['name'], 'Empresa Regional Verde')
        self.assertEqual(fallback['company']['name'], 'Empresa Segunda')

    def test_detail_exact_schema_utc_history_ascending_stable_no_private_data(self):
        response = self.get(detail=self.application_ids[2])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        body = response.get_json()
        self.assert_minimal(body, detail=True)
        self.assertEqual(body['updated_at'], '2026-11-25T13:01:02.345678Z')
        self.assertEqual([row['id'] for row in body['history']], self.history_ids)
        self.assertIsNone(body['history'][0]['from_status'])
        self.assertEqual(body['candidate']['name'], 'Ana Ação 002')
        self.assertEqual(body['job'], {'id': self.job_ids['owner'], 'title': 'Analista de Integração'})
        raw = response.get_data(as_text=True) + self.get().get_data(as_text=True)
        for forbidden in ('PRIVATE', 'private-', 'private@', 'reason', 'resume', 'email', 'phone', 'token', 'actor_user_id', 'user_id'):
            self.assertNotIn(forbidden, raw)

    def test_detail_without_history_and_unknown_id(self):
        self.assertEqual(self.get(detail=self.application_ids[0]).get_json()['history'], [])
        for identity in (0, 999999, self.foreign_application_id):
            response = self.get(detail=identity)
            self.assertEqual(response.status_code, 404)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')

    def test_pagination_stable_no_overlap_and_applied_at_first(self):
        found = []
        for page in (1, 2, 3):
            body = self.listing({'page': page, 'per_page': 20})
            self.assertEqual((body['page'], body['pages']), (page, 3))
            found.extend(item['id'] for item in body['items'])
        self.assertEqual(found, list(reversed(self.application_ids)))
        self.assertEqual(len(set(found)), 55)
        with app.app_context():
            db.session.get(Application, self.application_ids[0]).applied_at = datetime(2026, 11, 27)
            db.session.commit()
        self.assertEqual(self.listing()['items'][0]['id'], self.application_ids[0])

    def test_page_beyond_total_cap_and_empty_pages(self):
        body = self.listing({'per_page': 1000})
        self.assertEqual((body['per_page'], len(body['items'])), (100, 55))
        body = self.listing({'page': 999})
        self.assertEqual((body['items'], body['total'], body['pages']), ([], 55, 3))
        body = self.listing({'q': 'no-match'})
        self.assertEqual((body['items'], body['total'], body['pages']), ([], 0, 0))
        self.assertEqual(body['status_counts'], dict.fromkeys(ApplicationStatus.ALL, 0))

    def test_each_six_status_filters_counts_exclude_only_status(self):
        for status in ApplicationStatus.ALL:
            body = self.listing({'status': status, 'per_page': 100})
            self.assertEqual(body['total'], self.expected_counts[status])
            self.assertTrue(all(item['status'] == status for item in body['items']))
            self.assertEqual(body['status_counts'], self.expected_counts)

    def test_search_candidate_full_name_job_title_regional_name_and_fallback(self):
        for value, expected in (
            ('ana acao 002', 1), ('Integração', 50), ('integracao', 50),
            ('Regional Verde', 50), ('Empresa Segunda', 5), ('Global Azul', 0),
            ('Foreign Only Alias', 0), ('Foreign Secret', 0),
        ):
            self.assertEqual(self.listing({'q': value})['total'], expected, value)
        self.assertEqual(self.listing({'q': 'Ana Ação'})['total'], 55)

    def test_search_escapes_percent_underscore_backslash_and_injection(self):
        for value in ('%', '_', '\\', "' OR 1=1 --"):
            self.assertEqual(self.listing({'q': value})['total'], 0)
        with app.app_context():
            db.session.get(Candidate, self.candidate_ids[0]).first_name = 'Ana%_\\'
            db.session.commit()
        for value in ('%', '_', '\\', 'Ana%_\\'):
            body = self.listing({'q': value})
            self.assertEqual([item['id'] for item in body['items']], [self.application_ids[0]])

    def test_positive_company_job_filters_combination_and_count_scope(self):
        body = self.listing({'company_id': self.company_ids['owner'], 'job_id': self.job_ids['owner'], 'q': 'integração', 'status': 'applied'})
        expected = Counter(ApplicationStatus.ALL[i % 6] for i in range(50))
        self.assertEqual(body['total'], expected['applied'])
        self.assertEqual(body['status_counts'], {status: expected[status] for status in ApplicationStatus.ALL})
        for params in (
            {'company_id': self.company_ids['other_owner'], 'job_id': self.job_ids['owner']},
            {'company_id': self.company_ids['foreign_owner']}, {'job_id': self.job_ids['foreign_owner']},
            {'job_id': 999999}, {'company_id': 999999},
        ):
            body = self.listing(params)
            self.assertEqual(body['total'], 0)
            self.assertEqual(sum(body['status_counts'].values()), 0)

    def test_empty_company_display_name_falls_back_in_payload_and_search(self):
        with app.app_context():
            CompanySite.query.filter_by(company_id=self.company_ids['owner'], site_id=self.site_ids['BR']).one().display_name = ''
            db.session.commit()
        body = self.listing({'q': 'Global Azul'})
        self.assertEqual(body['total'], 50)
        self.assertTrue(all(item['company']['name'] == 'Empresa Global Azul' for item in body['items']))

    def dates(self, code, times):
        ids = self.application_ids[:len(times)]
        if code == 'BR':
            with app.app_context():
                Application.query.filter_by(site_id=self.site_ids['BR']).update({'applied_at': datetime(2020, 1, 1)})
                for identity, value in zip(ids, times):
                    db.session.get(Application, identity).applied_at = value
                db.session.commit()
        else:
            with app.app_context():
                for candidate_id, value in zip(self.candidate_ids[1:], times):
                    db.session.add(CandidateSite(candidate_id=candidate_id, site_id=self.site_ids['US']))
                    db.session.flush()
                    application = Application(candidate_id=candidate_id, job_id=self.job_ids['foreign_owner'], site_id=self.site_ids['US'],
                                              status='applied', applied_at=value)
                    db.session.add(application)
                    db.session.flush()
                    ids.append(application.id)
                db.session.commit()
            ids = ids[-len(times):]
        return ids

    def test_inclusive_local_date_limits_convert_to_utc_not_utc_calendar(self):
        ids = self.dates('BR', [
            datetime(2026, 11, 25, 2, 59, 59, 999999), datetime(2026, 11, 25, 3),
            datetime(2026, 11, 26, 2, 59, 59, 999999), datetime(2026, 11, 26, 3),
        ])
        body = self.listing({'date_from': '2026-11-25', 'date_to': '2026-11-25'})
        self.assertEqual([item['id'] for item in body['items']], [ids[2], ids[1]])
        self.assertEqual(sum(body['status_counts'].values()), 2)
        self.assertEqual(body['items'][0]['applied_at'], '2026-11-26T02:59:59.999999Z')
        self.assertEqual(self.listing({'date_from': '2026-11-25'})['total'], 3)
        self.assertEqual(self.listing({'date_to': '2026-11-25'})['total'], 54)

    def test_date_and_status_counts_share_date_scope(self):
        self.dates('BR', [datetime(2026, 11, 25, 3), datetime(2026, 11, 25, 5), datetime(2026, 11, 26, 3)])
        body = self.listing({'date_from': '2026-11-25', 'date_to': '2026-11-25', 'status': 'applied'})
        self.assertEqual(body['total'], 1)
        self.assertEqual(body['status_counts'], {'applied': 1, 'reviewing': 1, 'interview': 0, 'accepted': 0, 'rejected': 0, 'withdrawn': 0})

    def test_dst_spring_forward_day_is_23_hours(self):
        ids = self.dates('US', [
            datetime(2026, 3, 8, 4, 59, 59, 999999), datetime(2026, 3, 8, 5),
            datetime(2026, 3, 9, 3, 59, 59, 999999), datetime(2026, 3, 9, 4),
        ])
        body = self.listing({'date_from': '2026-03-08', 'date_to': '2026-03-08'}, headers=self.token('foreign_admin', 'US'))
        self.assertEqual([item['id'] for item in body['items']], [ids[2], ids[1]])
        self.assertEqual(body['site'], {'code': 'US', 'timezone': 'America/New_York', 'locale': 'en-US'})

    def test_dst_fall_back_day_includes_25th_hour(self):
        ids = self.dates('US', [
            datetime(2026, 11, 1, 3, 59, 59, 999999), datetime(2026, 11, 1, 4),
            datetime(2026, 11, 2, 4, 59, 59, 999999), datetime(2026, 11, 2, 5),
        ])
        body = self.listing({'date_from': '2026-11-01', 'date_to': '2026-11-01'}, headers=self.token('foreign_admin', 'US'))
        self.assertEqual([item['id'] for item in body['items']], [ids[2], ids[1]])

    def test_invalid_filters_400_code_no_store(self):
        invalid = []
        for field in ('page', 'per_page', 'company_id', 'job_id'):
            invalid.extend({field: value} for value in ('0', '-1', '1.5', 'nan', '', ' 1', '+1', '2147483648', '9' * 200))
        invalid.extend({'status': status} for status in ('bogus', '', 'pending', 'approved', 'APPLIED', 'all'))
        for field in ('date_from', 'date_to'):
            invalid.extend({field: value} for value in ('', '2026-02-29', '2026-11-31', '2026-1-01', '20261125', '2026-11-25T00:00:00Z', '0000-01-01'))
        invalid.extend(({'date_from': '2026-11-26', 'date_to': '2026-11-25'}, {'q': 'x' * 256}, {'q': 'abc\x00xyz'}, {'unrecognized': 'x'}))
        invalid.append([('status', 'applied'), ('status', 'reviewing')])
        for params in invalid:
            with self.subTest(params=params):
                response = self.get(params)
                self.assertEqual(response.status_code, 400, response.get_json())
                self.assertEqual(response.get_json()['code'], 'invalid_filter')
                self.assertEqual(response.headers['Cache-Control'], 'no-store')

    def test_date_extremes_valid_when_timezone_conversion_representable(self):
        body = self.listing({'date_from': '0001-01-02', 'date_to': '9999-12-30'})
        self.assertEqual(body['total'], 55)
        self.assertEqual(self.get({'date_to': '9999-12-31'}).status_code, 400)

    def test_cross_site_list_detail_never_share_history_or_candidate(self):
        body = self.listing(headers=self.token('foreign_admin', 'US'))
        self.assertEqual([item['id'] for item in body['items']], [self.foreign_application_id])
        foreign_headers = self.token('foreign_admin', 'US')
        self.assertEqual(self.get(detail=self.application_ids[2], headers=foreign_headers).status_code, 404)
        self.assertEqual(self.get(detail=self.foreign_application_id).status_code, 404)
        foreign_detail = self.get(detail=self.foreign_application_id, headers=foreign_headers)
        self.assertEqual(foreign_detail.status_code, 200)
        self.assertEqual(foreign_detail.get_json()['history'], [])

    def test_application_site_mandatory_even_if_job_and_candidate_are_local(self):
        identity = self.raw('INSERT INTO applications (job_id,candidate_id,site_id,status,applied_at) VALUES (?,?,?,?,?)',
                            (self.job_ids['owner'], self.foreign_candidate_id, self.site_ids['US'], 'applied', '2026-11-25 12:00:00'))
        # Give candidate a valid BR presence so application.site_id alone excludes it.
        with app.app_context():
            db.session.add(CandidateSite(candidate_id=self.foreign_candidate_id, site_id=self.site_ids['BR']))
            db.session.commit()
        self.assertEqual(self.listing()['total'], 55)
        self.assertEqual(self.get(detail=identity).status_code, 404)

    def test_job_site_mandatory_for_inconsistent_legacy_application(self):
        identity = self.raw('INSERT INTO applications (job_id,candidate_id,site_id,status,applied_at) VALUES (?,?,?,?,?)',
                            (self.job_ids['foreign_owner'], self.candidate_ids[1], self.site_ids['BR'], 'applied', '2026-11-25 12:00:00'))
        self.assertEqual(self.listing()['total'], 55)
        self.assertEqual(self.get(detail=identity).status_code, 404)

    def test_candidate_site_mandatory_for_inconsistent_legacy_application(self):
        identity = self.raw('INSERT INTO applications (job_id,candidate_id,site_id,status,applied_at) VALUES (?,?,?,?,?)',
                            (self.job_ids['owner'], self.foreign_candidate_id, self.site_ids['BR'], 'applied', '2026-11-25 12:00:00'))
        self.assertEqual(self.listing()['total'], 55)
        self.assertEqual(self.listing({'q': 'Foreign Secret Candidate'})['total'], 0)
        self.assertEqual(self.get(detail=identity).status_code, 404)

    def test_company_site_mandatory_and_no_synthesized_memberships(self):
        self.raw('DELETE FROM company_sites WHERE company_id=? AND site_id=?', (self.company_ids['other_owner'], self.site_ids['BR']))
        self.assertEqual(self.listing()['total'], 50)
        self.assertEqual(self.get(detail=self.application_ids[-1]).status_code, 404)
        with app.app_context():
            self.assertIsNone(CompanySite.query.filter_by(company_id=self.company_ids['other_owner'], site_id=self.site_ids['BR']).first())

    def test_rbac_default_super_only_but_explicit_permission_grant_supported(self):
        self.assertTrue(DEFAULT_PERMISSIONS[AdminRole.SUPER_ADMIN][AdminPermission.VIEW_APPLICATIONS])
        for name in ('admin', 'mod', 'candidate', 'owner'):
            headers = self.token(name)
            for identity in (None, self.application_ids[0]):
                response = self.get(detail=identity, headers=headers)
                self.assertEqual(response.status_code, 403, name)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
        for name in ('super', 'platform'):
            self.assertEqual(self.get(headers=self.token(name)).status_code, 200)
        with app.app_context():
            admin = db.session.get(Admin, self.admin_ids['admin'])
            admin.update_permission(AdminPermission.VIEW_APPLICATIONS, True)
            db.session.commit()
        headers = self.token('admin')
        self.assertEqual(self.get(headers=headers).status_code, 200)
        self.assertEqual(self.get(detail=self.application_ids[0], headers=headers).status_code, 200)
        self.assertTrue(self.client.get('/api/admin/access-capabilities', headers=headers).get_json()['can_view_applications'])

    def test_rbac_legacy_permissions_missing_key_denied_and_capability_matches(self):
        with app.app_context():
            for name in ('admin', 'mod'):
                db.session.get(Admin, self.admin_ids[name]).permissions = {'manage_jobs': True, 'view_reports': True}
            db.session.commit()
        for name, expected in (('super', True), ('platform', True), ('admin', False), ('mod', False)):
            headers = self.token(name)
            capabilities = self.client.get('/api/admin/access-capabilities', headers=headers)
            self.assertIs(capabilities.get_json()['can_view_applications'], expected)
            self.assertEqual(self.get(headers=headers).status_code, 200 if expected else 403)

    def test_rbac_revoking_permission_blocks_get_detail_and_capability(self):
        with app.app_context():
            admin = db.session.get(Admin, self.admin_ids['admin'])
            admin.update_permission(AdminPermission.VIEW_APPLICATIONS, False)
            db.session.commit()
        headers = self.token('admin')
        self.assertFalse(self.client.get('/api/admin/access-capabilities', headers=headers).get_json()['can_view_applications'])
        self.assertEqual(self.get(headers=headers).status_code, 403)
        self.assertEqual(self.get(detail=self.application_ids[0], headers=headers).status_code, 403)

    def test_rbac_explicit_site_assignment_required_even_platform(self):
        for name in ('super', 'platform'):
            with app.app_context():
                AdminSite.query.filter_by(admin_id=self.admin_ids[name], site_id=self.site_ids['BR']).one().is_active = False
                db.session.commit()
            self.assertEqual(self.get(headers=self.token(name)).status_code, 403)
        self.assertEqual(self.get(headers=self.token('foreign_admin')).status_code, 403)

    def test_site_claim_host_mismatch_missing_site_inactive_user_and_revoked_family(self):
        self.assertEqual(self.get(headers={**self.headers, 'Host': US_HOST}).status_code, 403)
        self.assertEqual(self.get(headers=self.token('super', missing_site=True)).status_code, 401)
        self.assertEqual(self.get(headers=self.token('super', 'US')).status_code, 403)
        with app.app_context():
            SessionFamily.query.filter_by(user_id=self.users['super']).update({'revoked_at': datetime.utcnow()})
            db.session.commit()
        self.assertEqual(self.get().status_code, 401)
        headers = self.token('platform')
        with app.app_context():
            db.session.get(User, self.users['platform']).is_active = False
            db.session.commit()
        self.assertEqual(self.get(headers=headers).status_code, 401)

    def test_missing_invalid_expired_refresh_tokens_no_store(self):
        for headers in (
            {'Host': BR_HOST}, {'Host': BR_HOST, 'Authorization': 'Bearer invalid'},
            self.token('super', refresh=True), self.token('super', expired=True),
        ):
            for identity in (None, self.application_ids[0]):
                response = self.get(detail=identity, headers=headers)
                self.assertIn(response.status_code, (401, 422))
                self.assertEqual(response.headers['Cache-Control'], 'no-store')

    def test_write_methods_not_supported_and_never_change_db(self):
        with app.app_context():
            before = [(row.id, row.status, row.updated_at) for row in Application.query.order_by(Application.id)]
            histories = ApplicationStatusEvent.query.count()
        for method in ('POST', 'PUT', 'PATCH', 'DELETE'):
            for path in (BASE, BASE + '/' + str(self.application_ids[0])):
                response = self.client.open(path, method=method, headers=self.headers, json={'status': 'rejected'})
                self.assertEqual(response.status_code, 405)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                self.assertNotIn(method, response.headers['Allow'])
        with app.app_context():
            self.assertEqual(before, [(row.id, row.status, row.updated_at) for row in Application.query.order_by(Application.id)])
            self.assertEqual(histories, ApplicationStatusEvent.query.count())

    def test_no_store_for_early_context_router_failures_head_options(self):
        for path, headers, status in (
            (BASE, {'Host': 'unregistered.invalid'}, 404),
            (BASE + '/not-an-id', self.headers, 404),
            (BASE + '?site_id=1', self.headers, 400),
        ):
            response = self.client.get(path, headers=headers)
            self.assertEqual(response.status_code, status)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
        for method in ('HEAD', 'OPTIONS'):
            response = self.client.open(BASE, method=method, headers=self.headers)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')

    def test_queries_constant_without_n_plus_one_no_writes_or_private_projection(self):
        with app.app_context():
            engine = db.engine
        statements = []
        def record(_conn, _cursor, statement, _parameters, _context, _executemany):
            statements.append(statement)
        event.listen(engine, 'before_cursor_execute', record)
        try:
            self.assertEqual(self.get({'per_page': 1}).status_code, 200)
            small = list(statements)
            statements.clear()
            self.assertEqual(self.get({'per_page': 100}).status_code, 200)
            large = list(statements)
            statements.clear()
            self.assertEqual(self.get(detail=self.application_ids[2]).status_code, 200)
            detail = list(statements)
        finally:
            event.remove(engine, 'before_cursor_execute', record)
        self.assertEqual(len(small), len(large))
        # Three application SELECTs: grouped counts, total, page projection.
        self.assertEqual(len([sql for sql in large if 'FROM applications' in sql]), 3)
        self.assertEqual(len([sql for sql in detail if 'FROM application_status_events' in sql]), 1)
        for sql in large + detail:
            self.assertTrue(sql.lstrip().upper().startswith('SELECT'), sql)
            self.assertNotIn('email_outbox', sql)
            projection = sql.split('FROM applications', 1)[0] if 'FROM applications' in sql else ''
            for forbidden in ('resume_url', 'phone', 'professional_summary', 'application_contact_email'):
                self.assertNotIn(forbidden, projection)
        history_sql = next(sql for sql in detail if 'FROM application_status_events' in sql)
        self.assertNotIn('reason', history_sql)
        self.assertNotIn('actor_user_id', history_sql)

    def test_no_dependency_on_email_outbox_table(self):
        self.raw('DROP TABLE email_outbox')
        self.assertEqual(self.get().status_code, 200)
        self.assertEqual(self.get(detail=self.application_ids[2]).status_code, 200)

    def test_read_failures_generic_no_query_or_secret_echo(self):
        with patch('src.routes.admin_applications._scoped_query', side_effect=RuntimeError('PRIVATE SQL PII TOKEN')):
            for identity in (None, self.application_ids[0]):
                response = self.get(detail=identity)
                self.assertEqual(response.status_code, 500)
                self.assertEqual(response.headers['Cache-Control'], 'no-store')
                self.assertNotIn('PRIVATE', response.get_data(as_text=True))

    def test_locale_is_site_default_not_client_header(self):
        body = self.listing(headers={**self.headers, 'Accept-Language': 'en-US'})
        self.assertEqual(body['site']['locale'], 'pt-BR')


if __name__ == '__main__':
    unittest.main()
