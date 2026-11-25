"""Local-only CAS/editor regressions. Reuses the existing fixture without changing its tests.

Run: .venv/bin/python -m unittest discover -s tests -p test_email_template_revisions.py -v
"""
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
import importlib.util
from pathlib import Path
from unittest.mock import patch

import test_email_events as fixture
from src.routes import admin_emails as routes
from src.models.email_events import EmailTemplate, EmailTemplateVersion
from src.config import db


class EmailTemplateRevisionTests(unittest.TestCase):
    setUp = fixture.EmailEventsTests.setUp
    token = fixture.EmailEventsTests.token
    api = fixture.EmailEventsTests.api

    @classmethod
    def setUpClass(cls):
        fixture.EmailEventsTests.setUpClass.__func__(cls)
        cls.no_transport = patch.object(fixture.mail, 'send_transactional_email', side_effect=AssertionError('No real sends'))
        cls.no_transport.start()

    @classmethod
    def tearDownClass(cls):
        cls.no_transport.stop()
        fixture.EmailEventsTests.tearDownClass.__func__(cls)

    def save(self, revision=0, subject=None, locale='pt-BR'):
        body = dict(fixture.GOOD, expected_revision=revision)
        if subject:
            body['subject'] = subject
        return self.api('put', '/templates/application.created.company/' + locale, body)

    def create(self, subject=None):
        response = self.save(subject=subject)
        self.assertEqual(response.status_code, 200, response.get_json())
        return response.get_json()['template']

    def publish(self, template):
        return self.api('post', f"/templates/{template['id']}/publish",
                        {'expected_revision': template['revision'], 'version_id': template['draft']['id']})

    def current(self):
        return self.api('get', '/templates').get_json()['templates'][0]

    def all_versions(self, template):
        return self.api('get', f"/templates/{template['id']}/versions").get_json()['versions']

    def race(self, operations):
        """Barrier inside the CAS forces separate request sessions to read the same pre-write row."""
        gate = threading.Barrier(len(operations), timeout=10)
        original = routes._claim_template_revision

        def synchronized_claim(template, expected):
            gate.wait()
            return original(template, expected)

        def request(operation):
            method, path, body = operation
            with fixture.app.test_client() as client:
                response = getattr(client, method)('/api/admin/emails' + path, headers=self.headers, json=body)
                return response.status_code, response.get_json()

        with patch.object(routes, '_claim_template_revision', side_effect=synchronized_claim):
            with ThreadPoolExecutor(max_workers=len(operations)) as pool:
                results = list(pool.map(request, operations))
        self.assertEqual(sorted(code for code, _ in results), [200, 409], results)
        loser = next(data for code, data in results if code == 409)
        self.assertEqual(loser['code'], 'revision_conflict')
        self.assertIsNotNone(loser['template'])
        return results

    def test_revision_required_strict_for_save_publish_and_active(self):
        template = self.create()
        for value in (None, True, False, -1, '1', 1.0):
            for method, path, fields in (
                ('put', '/templates/application.created.company/pt-BR', fixture.GOOD),
                ('post', f"/templates/{template['id']}/publish", {'version_id': template['draft']['id']}),
                ('put', f"/templates/{template['id']}/active", {'is_active': False}),
            ):
                for body in (dict(fields), dict(fields, expected_revision=value)):
                    with self.subTest(method=method, body=body):
                        response = self.api(method, path, body)
                        self.assertEqual(response.status_code, 400, response.get_json())
                        self.assertEqual(response.get_json()['code'], 'invalid_revision')
        self.assertEqual(self.current()['revision'], 1)

    def test_absent_identity_uses_zero_and_conflict_returns_latest(self):
        self.assertEqual(self.save(7).status_code, 409)
        template = self.create()
        self.assertEqual(template['revision'], 1)
        stale = self.save(0)
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.get_json()['template']['revision'], 1)

    def test_two_edits_same_draft_id_are_detected(self):
        original = self.create()
        changed = self.save(1, 'Segunda edição {{vaga_titulo}}').get_json()['template']
        self.assertEqual(changed['draft']['id'], original['draft']['id'])
        self.assertEqual(changed['revision'], 2)
        response = self.save(1, 'Texto local antigo {{vaga_titulo}}')
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.get_json()['template']['draft']['subject'], changed['draft']['subject'])
        self.assertEqual(self.current(), changed)

    def test_save_response_cannot_adopt_an_intervening_post_commit_edit(self):
        template = self.create()
        with fixture.app.app_context():
            engine = db.engine
            session_type = type(db.session())
        original_commit = session_type.commit
        injected = False

        def commit_then_other_editor(session):
            nonlocal injected
            original_commit(session)
            if not injected:
                injected = True
                with engine.begin() as connection:
                    connection.execute(db.text('UPDATE email_templates SET revision=revision+1 WHERE id=:id'),
                                       {'id': template['id']})
                    connection.execute(db.text('UPDATE email_template_versions SET subject=:subject WHERE id=:id'),
                                       {'id': template['draft']['id'], 'subject': 'Outro editor após commit'})

        with patch.object(session_type, 'commit', commit_then_other_editor):
            response = self.save(1, 'Texto que eu salvei')
        self.assertEqual(response.status_code, 200, response.get_json())
        own = response.get_json()['template']
        self.assertEqual(own['revision'], 2)
        self.assertEqual(own['draft']['subject'], 'Texto que eu salvei')
        self.assertEqual(self.current()['revision'], 3)
        self.assertEqual(self.current()['draft']['subject'], 'Outro editor após commit')
        self.assertEqual(self.publish(own).status_code, 409)

    def test_concurrent_creation_unique_identity_only_one_wins(self):
        gate = threading.Barrier(2, timeout=10)
        # Place the barrier after both requests have observed the absent identity.
        original = routes._current_admin

        def synchronized_admin():
            admin = original()
            gate.wait()
            return admin

        def create_request(subject):
            with fixture.app.test_client() as client:
                response = client.put('/api/admin/emails/templates/application.created.company/pt-BR',
                                      headers=self.headers, json=dict(fixture.GOOD, subject=subject, expected_revision=0))
                return response.status_code, response.get_json()

        with patch.object(routes, '_current_admin', side_effect=synchronized_admin):
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(create_request, ('Criação A', 'Criação B')))
        self.assertEqual(sorted(code for code, _ in results), [200, 409], results)
        self.assertEqual(self.current()['revision'], 1)
        with fixture.app.app_context():
            self.assertEqual(EmailTemplate.query.count(), 1)
            self.assertEqual(EmailTemplateVersion.query.count(), 1)

    def test_two_concurrent_saves_same_draft_only_one_wins(self):
        template = self.create()
        path = '/templates/application.created.company/pt-BR'
        results = self.race([('put', path, dict(fixture.GOOD, expected_revision=1, subject=subject))
                             for subject in ('Editor A {{vaga_titulo}}', 'Editor B {{vaga_titulo}}')])
        winner = next(data['template'] for code, data in results if code == 200)
        current = self.current()
        self.assertEqual(current['revision'], 2)
        self.assertEqual(current['draft']['id'], template['draft']['id'])
        self.assertEqual(current['draft']['subject'], winner['draft']['subject'])
        self.assertEqual(len(self.all_versions(template)), 1)

    def test_save_races_publish_without_mutating_published_content(self):
        template = self.create()
        results = self.race([
            ('put', '/templates/application.created.company/pt-BR',
             dict(fixture.GOOD, expected_revision=1, subject='Edição concorrente {{vaga_titulo}}')),
            ('post', f"/templates/{template['id']}/publish", {'expected_revision': 1, 'version_id': template['draft']['id']}),
        ])
        current = self.current()
        self.assertEqual(current['revision'], 2)
        if results[1][0] == 200:
            self.assertIsNone(current['draft'])
            self.assertEqual(current['published']['subject'], fixture.GOOD['subject'])
            saved = self.save(2, 'Novo rascunho {{vaga_titulo}}').get_json()['template']
            self.assertNotEqual(saved['draft']['id'], current['published']['id'])
            self.assertEqual(saved['published'], current['published'])
        else:
            self.assertIsNone(current['published'])
            self.assertEqual(current['draft']['subject'], 'Edição concorrente {{vaga_titulo}}')
            self.assertEqual(self.publish(current).status_code, 200)
            self.assertEqual(self.current()['published']['subject'], 'Edição concorrente {{vaga_titulo}}')

    def test_concurrent_publish_archives_once_and_keeps_all_bodies(self):
        first = self.create()
        self.assertEqual(self.publish(first).status_code, 200)
        snapshot = self.all_versions(first)[0]
        second = self.save(2, 'Versão 2 {{vaga_titulo}}').get_json()['template']
        path = f"/templates/{second['id']}/publish"
        self.race([('post', path, {'expected_revision': 3, 'version_id': second['draft']['id']})] * 2)
        current = self.current()
        self.assertEqual(current['revision'], 4)
        self.assertIsNone(current['draft'])
        versions = self.all_versions(first)
        self.assertEqual([(v['version_no'], v['status']) for v in versions], [(2, 'published'), (1, 'archived')])
        for field in ('subject', 'html_body', 'text_body', 'published_at', 'author_admin_id', 'created_at'):
            self.assertEqual(versions[1][field], snapshot[field])

    def test_active_serializes_with_save_and_publish(self):
        template = self.create()
        self.race([
            ('put', f"/templates/{template['id']}/active", {'is_active': False, 'expected_revision': 1}),
            ('put', '/templates/application.created.company/pt-BR', dict(fixture.GOOD, expected_revision=1)),
        ])
        current = self.current()
        self.assertEqual(current['revision'], 2)
        self.race([
            ('put', f"/templates/{template['id']}/active", {'is_active': True, 'expected_revision': 2}),
            ('post', f"/templates/{template['id']}/publish", {'expected_revision': 2}),
        ])
        self.assertEqual(self.current()['revision'], 3)
        self.assertEqual(len(self.all_versions(template)), 1)

    def test_stale_publish_and_active_cannot_follow_save(self):
        template = self.create()
        self.save(1, 'Conteúdo novo {{vaga_titulo}}')
        self.assertEqual(self.publish(template).status_code, 409)
        response = self.api('put', f"/templates/{template['id']}/active", {'expected_revision': 1, 'is_active': False})
        self.assertEqual(response.status_code, 409)
        self.assertTrue(self.current()['is_active'])
        self.assertIsNone(self.current()['published'])
        self.assertEqual(self.current()['revision'], 2)

    def test_publish_failure_rolls_back_revision_and_previous_publication(self):
        template = self.create()
        self.publish(template)
        second = self.save(2, 'Nova {{vaga_titulo}}').get_json()['template']
        with patch.object(routes, '_audit_admin', side_effect=RuntimeError('rollback test')):
            with self.assertRaisesRegex(RuntimeError, 'rollback test'):
                self.publish(second)
        current = self.current()
        self.assertEqual(current['revision'], 3)
        self.assertEqual(current['published']['id'], template['draft']['id'])
        self.assertEqual(current['draft']['status'], 'draft')

    def test_preview_readonly_no_revision_increment_and_stale_preview_rejected(self):
        template = self.create()
        with fixture.app.app_context():
            admin = fixture.Admin.query.filter_by(name='mod').one()
            admin.permissions = {'manage_emails': True}
            db.session.commit()
        headers = self.token('mod')
        response = self.api('post', f"/templates/{template['id']}/preview", headers=headers)
        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertEqual(response.get_json()['revision'], 1)
        self.assertEqual(self.current()['revision'], 1)
        self.assertEqual(self.api('put', '/templates/application.created.company/pt-BR',
                                  dict(fixture.GOOD, expected_revision=1), headers=headers).status_code, 403)
        self.save(1, 'Prévia atual {{vaga_titulo}}')
        stale = self.api('post', f"/templates/{template['id']}/preview", {'expected_revision': 1})
        self.assertEqual(stale.status_code, 409)
        response = self.api('post', f"/templates/{template['id']}/preview", {'expected_revision': 2})
        self.assertEqual(response.status_code, 200)
        self.assertIn('Prévia atual', response.get_json()['subject'])
        self.assertEqual(self.current()['revision'], 2)
        with fixture.app.app_context():
            self.assertEqual(fixture.EmailOutbox.query.count(), 0)

    def test_revision_is_per_identity_and_pt_en_es_preserved(self):
        catalog = self.api('get', '/catalog').get_json()
        defaults = catalog['events'][0]['defaults']
        for locale in ('pt-BR', 'en-US', 'es-ES'):
            response = self.api('put', '/templates/application.created.company/' + locale,
                                dict(defaults[locale], expected_revision=0))
            self.assertEqual(response.status_code, 200, response.get_json())
            template = response.get_json()['template']
            self.assertEqual(template['revision'], 1)
            self.assertEqual(template['locale'], locale)
            self.assertEqual(self.publish(template).status_code, 200)
        templates = self.api('get', '/templates').get_json()['templates']
        self.assertEqual({template['locale']: template['revision'] for template in templates},
                         {'pt-BR': 2, 'en-US': 2, 'es-ES': 2})

    def test_server_default_revision_is_nonnullable(self):
        with fixture.app.app_context():
            column = EmailTemplate.__table__.c.revision
            self.assertFalse(column.nullable)
            self.assertEqual(str(column.server_default.arg), '1')
            db.session.execute(db.text("INSERT INTO email_templates (site_id, event_key, locale, name, is_active, created_at) "
                                       "VALUES (:site, 'application.created.company', 'en-US', 'Existing', 1, CURRENT_TIMESTAMP)"),
                               {'site': self.site_ids['BR']})
            db.session.commit()
            self.assertEqual(EmailTemplate.query.one().revision, 1)
            self.assertEqual(EmailTemplateVersion.query.count(), 0)

    def test_unpublished_migration_revision_default_preserves_existing_data_and_triggers(self):
        import sqlalchemy as sa
        from alembic.migration import MigrationContext
        from alembic.operations import Operations

        path = Path(__file__).resolve().parents[1] / 'migrations/versions/20261125_14_add_email_events.py'
        spec = importlib.util.spec_from_file_location('email_revision_migration_under_test', path)
        migration = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(migration)
        engine = sa.create_engine('sqlite:///:memory:')
        with engine.begin() as connection:
            for table in ('sites', 'admins', 'companies', 'users', 'applications', 'company_users'):
                connection.exec_driver_sql(f'CREATE TABLE {table} (id INTEGER PRIMARY KEY, marker TEXT)')
                connection.exec_driver_sql(f"INSERT INTO {table} VALUES (1, 'keep-{table}')")
            # This test targets revision/template DDL. The unrelated jobs FK column is already
            # present (as in the model fixture); fresh-schema FK upgrade belongs to the parent.
            connection.exec_driver_sql('CREATE TABLE jobs (id INTEGER PRIMARY KEY, marker TEXT, '
                                       'responsible_company_user_id INTEGER REFERENCES company_users(id))')
            connection.exec_driver_sql('CREATE TABLE company_sites (id INTEGER PRIMARY KEY, marker TEXT)')
            connection.exec_driver_sql("INSERT INTO jobs (id, marker) VALUES (1, 'keep-job')")
            connection.exec_driver_sql("INSERT INTO company_sites VALUES (1, 'keep-membership')")
            connection.exec_driver_sql('CREATE TABLE fixture_trigger_log (marker TEXT)')
            connection.exec_driver_sql('CREATE TRIGGER fixture_company_sites_trigger AFTER INSERT ON company_sites '
                                       'BEGIN INSERT INTO fixture_trigger_log VALUES (NEW.marker); END')
            connection.exec_driver_sql('CREATE INDEX fixture_jobs_marker_index ON jobs (marker)')
            with Operations.context(MigrationContext.configure(connection)):
                migration.upgrade()
            revision_column = next(column for column in sa.inspect(connection).get_columns('email_templates')
                                   if column['name'] == 'revision')
            self.assertFalse(revision_column['nullable'])
            self.assertEqual(str(revision_column['default']).strip("'"), '1')
            connection.exec_driver_sql("INSERT INTO email_templates "
                                       "(site_id, event_key, locale, name, is_active, created_at) "
                                       "VALUES (1, 'application.created.company', 'pt-BR', 'Test', 1, CURRENT_TIMESTAMP)")
            self.assertEqual(connection.exec_driver_sql('SELECT revision FROM email_templates').scalar(), 1)
            self.assertEqual(connection.exec_driver_sql('SELECT marker FROM jobs WHERE id=1').scalar(), 'keep-job')
            self.assertEqual(connection.exec_driver_sql('SELECT marker FROM company_sites WHERE id=1').scalar(), 'keep-membership')
            connection.exec_driver_sql("INSERT INTO company_sites (id, marker) VALUES (2, 'trigger-survived')")
            self.assertEqual(connection.exec_driver_sql('SELECT marker FROM fixture_trigger_log').scalar(), 'trigger-survived')
            self.assertIn('fixture_jobs_marker_index', [index['name'] for index in sa.inspect(connection).get_indexes('jobs')])
            for table in ('sites', 'admins', 'companies', 'users', 'applications', 'company_users'):
                self.assertEqual(connection.exec_driver_sql(f'SELECT marker FROM {table} WHERE id=1').scalar(), 'keep-' + table)
        engine.dispose()


if __name__ == '__main__':
    unittest.main()
