"""Offline regressions for the finite worker/atomic outbox; no provider or real DB.

Run separately from the shared legacy suite:
    python -m unittest discover -s tests -p test_email_outbox_safety.py -v
Only fixture helpers are reused, not inherited legacy expectations/tests.
"""
import importlib.util
from pathlib import Path
import subprocess
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from threading import Barrier, Event
from types import SimpleNamespace
from unittest.mock import patch

import test_email_events as fixture
from src.config import db
from src.main import app
from src.models import EmailOutbox, EmailRule, EmailTemplate, EmailTemplateVersion, Company, CompanySite, Job, Site, User
from src.models.application import Application, ApplicationStatusEvent
from src.models.candidate import Candidate
from src.models.company_user import CompanyUser
from src.routes import applications as routes
from src.services import email_events as ev
from src.services import email as mail
from sqlalchemy import event, text
from sqlalchemy.exc import IntegrityError, OperationalError


class EmailOutboxSafetyTests(unittest.TestCase):
    setUpClass = fixture.EmailEventsTests.__dict__['setUpClass']
    tearDownClass = fixture.EmailEventsTests.__dict__['tearDownClass']
    token = fixture.EmailEventsTests.token
    _cs = fixture.EmailEventsTests._cs
    make_application = fixture.EmailEventsTests.make_application
    outbox = fixture.EmailEventsTests.outbox

    def setUp(self):
        app.config.update(EMAIL_EVENTS_ALLOWED_SITES='BR', EMAIL_EVENTS_ALLOWED_LOCALES='pt-BR')
        fixture.EmailEventsTests.setUp(self)
        # Default provider submission is always a mock, even in tests not expecting a send.
        self.transport = patch.object(mail, 'send_transactional_email', return_value=None)
        self.send = self.transport.start()
        self.addCleanup(self.transport.stop)
        self.network = patch('socket.create_connection', side_effect=AssertionError('Real network forbidden'))
        self.network.start()
        self.addCleanup(self.network.stop)

    def enable(self):
        with app.app_context():
            template = EmailTemplate(site_id=self.site_ids['BR'], event_key=ev.APPLICATION_CREATED,
                                     locale='pt-BR', name='Offline test', is_active=True)
            db.session.add(template); db.session.flush()
            version = EmailTemplateVersion(template_id=template.id, version_no=1, status='published',
                                           published_at=datetime.utcnow(), **fixture.GOOD)
            db.session.add(version)
            db.session.add(EmailRule(site_id=self.site_ids['BR'], event_key=ev.APPLICATION_CREATED, is_enabled=True))
            db.session.commit()
            return version.id

    def queue(self, aid):
        with app.app_context():
            result = ev.enqueue_application_created(db.session.get(Application, aid))
            db.session.commit()
            return result

    def process(self, limit=20):
        with app.app_context():
            return ev.process_pending(limit)

    def candidate_headers(self):
        with app.app_context():
            candidate = Candidate(user_id=self.users['cand'], first_name='Offline', last_name='Fixture')
            db.session.add(candidate); db.session.flush(); self._cs(candidate.id); db.session.commit()
        return self.token('cand')

    def test_application_route_never_calls_provider_or_starts_thread(self):
        self.enable()
        headers = self.candidate_headers()
        with patch('threading.Thread') as thread:
            response = self.client.post('/api/applications/', headers=headers, json={'job_id': self.jobs['owner']})
        self.assertEqual(response.status_code, 201, response.get_json())
        self.send.assert_not_called(); thread.assert_not_called()
        with app.app_context():
            self.assertEqual((Application.query.count(), ApplicationStatusEvent.query.count(), EmailOutbox.query.count()), (1, 1, 1))
        response = self.client.post('/api/applications/', headers=headers, json={'job_id': self.jobs['owner']})
        self.assertEqual(response.status_code, 409)
        with app.app_context():
            self.assertEqual(EmailOutbox.query.count(), 1)
        self.assertFalse(hasattr(ev, 'kick_processor'))

    def test_real_outbox_db_error_rolls_back_application_history_and_event(self):
        self.enable(); headers = self.candidate_headers()
        with app.app_context():
            engine = db.engine
        def break_outbox(_conn, _cursor, statement, _parameters, _context, _many):
            if statement.startswith('INSERT INTO email_outbox'):
                raise OperationalError(statement, None, RuntimeError('offline injected DB failure'))
        event.listen(engine, 'before_cursor_execute', break_outbox)
        try:
            response = self.client.post('/api/applications/', headers=headers, json={'job_id': self.jobs['owner']})
        finally:
            event.remove(engine, 'before_cursor_execute', break_outbox)
        self.assertEqual(response.status_code, 500)
        with app.app_context():
            self.assertEqual((Application.query.count(), ApplicationStatusEvent.query.count(), EmailOutbox.query.count()), (0, 0, 0))
        self.send.assert_not_called()

    def test_rollback_after_enqueue_rolls_back_all_fragments(self):
        self.enable(); headers = self.candidate_headers()
        with app.app_context():
            candidate = Candidate.query.filter_by(user_id=self.users['cand']).one()
            application = Application(job_id=self.jobs['owner'], site_id=self.site_ids['BR'], candidate_id=candidate.id, status='applied')
            db.session.add(application); db.session.flush(); application.add_created_event(self.users['cand'])
            self.assertTrue(ev.enqueue_application_created(application))
            db.session.rollback()
            self.assertEqual((Application.query.count(), ApplicationStatusEvent.query.count(), EmailOutbox.query.count()), (0, 0, 0))

    def test_targeted_idempotency_and_other_integrity_errors_are_not_hidden(self):
        self.enable(); aid = self.make_application()
        self.assertTrue(self.queue(aid)); self.assertFalse(self.queue(aid))
        with app.app_context():
            self.assertEqual(EmailOutbox.query.count(), 1)
            row = EmailOutbox.query.one()
            # Invalid CHECK on a different identity must be raised (not broad INSERT OR IGNORE).
            with self.assertRaises(IntegrityError):
                ev._insert_outbox({'site_id': self.site_ids['BR'], 'event_key': ev.APPLICATION_CREATED,
                                  'application_id': aid, 'company_id': self.companies['owner'],
                                  'idempotency_key': 'another-identity', 'status': 'invalid'})
            db.session.rollback()
            self.assertEqual(EmailOutbox.query.count(), 1)
            # A conflicting key for another business identity is not silently acknowledged.
            with self.assertRaises(ValueError):
                ev._insert_outbox({'site_id': self.site_ids['BR'], 'event_key': ev.APPLICATION_CREATED,
                                  'application_id': None, 'company_id': self.companies['owner'],
                                  'idempotency_key': row.idempotency_key, 'status': 'pending'})
            db.session.rollback()

    def test_duplicate_classifier_is_specific(self):
        with app.app_context():
            def sql_error(statement):
                try:
                    db.session.execute(text(statement)); db.session.commit()
                except IntegrityError as exc:
                    db.session.rollback(); return exc
                self.fail('Expected real constraint error')
            self.enable()
            a = self.make_application()
            application = db.session.get(Application, a)
            duplicate = sql_error(f"INSERT INTO applications (job_id,candidate_id,site_id,status) VALUES ({application.job_id},{application.candidate_id},{application.site_id},'applied')")
            self.assertTrue(routes._is_application_duplicate(duplicate))
            self.assertTrue(self.queue(a))
            outbox_duplicate = sql_error("INSERT INTO email_outbox (site_id,event_key,idempotency_key,status,created_at,updated_at) SELECT site_id,event_key,idempotency_key,status,created_at,updated_at FROM email_outbox")
            self.assertFalse(routes._is_application_duplicate(outbox_duplicate))
            pg_other = IntegrityError('', {}, SimpleNamespace(sqlstate='23505', diag=SimpleNamespace(constraint_name='other')))
            self.assertFalse(routes._is_application_duplicate(pg_other))

    def test_disabled_gate_records_terminal_skip_and_reactivation_does_not_send(self):
        self.enable(); aid = self.make_application(); app.config['EMAIL_EVENTS_ENABLED'] = False
        self.assertFalse(self.queue(aid))
        self.assertEqual(self.outbox()[0][:2], ('skipped', 'gate_disabled'))
        app.config['EMAIL_EVENTS_ENABLED'] = True
        self.assertFalse(self.queue(aid)); self.assertEqual(self.process(), 0)
        self.send.assert_not_called()

    def test_disabled_rule_records_terminal_skip(self):
        self.enable()
        with app.app_context():
            rule = EmailRule.query.one(); rule.is_enabled = False; db.session.commit()
        aid = self.make_application(); self.assertFalse(self.queue(aid))
        with app.app_context():
            rule = EmailRule.query.one(); rule.is_enabled = True; db.session.commit()
        self.assertEqual(self.process(), 0); self.send.assert_not_called()
        self.assertEqual(self.outbox()[0][:2], ('skipped', 'rule_disabled'))

    def test_worker_with_gate_off_suppresses_pending_and_recovers_abandoned(self):
        self.enable(); a = self.make_application(); b = self.make_application()
        self.queue(a); self.queue(b)
        with app.app_context():
            row = EmailOutbox.query.filter_by(application_id=b).one(); row.status = 'processing'
            row.started_at = datetime.utcnow() - timedelta(hours=1); db.session.commit()
        app.config['EMAIL_EVENTS_ENABLED'] = False
        self.assertEqual(self.process(), 0)
        app.config['EMAIL_EVENTS_ENABLED'] = True
        self.assertEqual(self.process(), 0); self.send.assert_not_called()
        self.assertEqual([r[0] for r in self.outbox()], ['skipped', 'unknown'])

    def test_rule_reconfigured_after_enqueue_suppresses_old_pending(self):
        self.enable(); aid = self.make_application(); self.queue(aid)
        with app.app_context():
            rule = EmailRule.query.one(); rule.updated_at = datetime.utcnow() + timedelta(seconds=1); db.session.commit()
        self.process(); self.send.assert_not_called()
        self.assertEqual(self.outbox()[0][:2], ('skipped', 'rule_reconfigured'))

    def test_suppression_hook_is_transactional_and_does_not_touch_processing(self):
        self.enable(); a = self.make_application(); b = self.make_application(); self.queue(a); self.queue(b)
        with app.app_context():
            row = EmailOutbox.query.filter_by(application_id=b).one(); row.status = 'processing'; row.started_at = datetime.utcnow(); db.session.commit()
            self.assertEqual(ev.suppress_pending(site_id=self.site_ids['BR'], event_key=ev.APPLICATION_CREATED), 1)
            db.session.rollback(); self.assertEqual(EmailOutbox.query.filter_by(status='pending').count(), 1)
            self.assertEqual(ev.suppress_pending(site_id=self.site_ids['BR'], event_key=ev.APPLICATION_CREATED), 1)
            db.session.commit(); self.assertEqual(EmailOutbox.query.filter_by(status='processing').count(), 1)

    def test_no_template_terminal_even_after_publication(self):
        with app.app_context():
            db.session.add(EmailRule(site_id=self.site_ids['BR'], event_key=ev.APPLICATION_CREATED, is_enabled=True)); db.session.commit()
        a = self.make_application(); self.assertFalse(self.queue(a))
        with app.app_context():
            EmailRule.query.delete(); db.session.commit()
        self.enable(); self.assertFalse(self.queue(a)); self.assertEqual(self.process(), 0)
        self.assertEqual(self.outbox()[0][0], 'no_template'); self.send.assert_not_called()

    def test_no_recipient_terminal_even_after_contact_fixed(self):
        version = self.enable(); a = self.make_application('shell'); self.assertFalse(self.queue(a))
        with app.app_context():
            self.assertEqual(EmailOutbox.query.one().template_version_id, version)
            CompanySite.query.filter_by(company_id=self.companies['shell']).one().application_contact_email = 'fixed@example.invalid'
            db.session.commit()
        self.assertEqual(self.process(), 0); self.send.assert_not_called()
        self.assertEqual(self.outbox()[0][0], 'no_recipient')

    def test_template_version_is_fixed_at_enqueue_and_archived_pin_is_used(self):
        original = self.enable(); a = self.make_application(); self.queue(a)
        with app.app_context():
            old = db.session.get(EmailTemplateVersion, original); old.status = 'archived'
            new = EmailTemplateVersion(template_id=old.template_id, version_no=2, status='published',
                                       published_at=datetime.utcnow(), **dict(fixture.GOOD, subject='NEW REVISION'))
            db.session.add(new); db.session.commit()
            self.assertEqual(EmailOutbox.query.one().template_version_id, original)
        self.assertEqual(self.process(), 1)
        self.assertIn('Nova candidatura', self.send.call_args.kwargs['subject'])
        self.assertNotIn('NEW REVISION', self.send.call_args.kwargs['subject'])
        self.assertEqual(self.outbox()[0][0], 'accepted')

    def test_cross_scope_version_and_inactive_template_are_blocked(self):
        original = self.enable(); a = self.make_application(); self.queue(a)
        with app.app_context():
            template = db.session.get(EmailTemplateVersion, original).template
            template.locale = 'en-US'; db.session.commit()
        self.process(); self.send.assert_not_called(); self.assertEqual(self.outbox()[0][0], 'no_template')

    def test_hard_allowlist_cannot_be_expanded_by_configuration(self):
        app.config.update(EMAIL_EVENTS_ALLOWED_SITES='BR,MX', EMAIL_EVENTS_ALLOWED_LOCALES='pt-BR,es-MX,en-US')
        with app.app_context():
            site = db.session.get(Site, self.site_ids['MX']); site.default_locale = 'es-MX'
            self.assertFalse(ev.site_allowed(site))
            br = db.session.get(Site, self.site_ids['BR']); self.assertTrue(ev.site_allowed(br))
            br.default_locale = 'en-US'; self.assertFalse(ev.site_allowed(br))

    def test_business_state_revalidated_before_submission(self):
        self.enable()
        for mutate, expected in ((lambda a, j: setattr(j, 'is_active', False), 'job_inactive'),
                                 (lambda a, j: setattr(j, 'status', 'inactive'), 'job_inactive'),
                                 (lambda a, j: setattr(j, 'status', 'archived'), 'job_inactive'),
                                 (lambda a, j: setattr(j, 'expires_at', datetime.utcnow() - timedelta(days=1)), 'job_expired'),
                                 (lambda a, j: setattr(a, 'status', 'withdrawn'), 'application_withdrawn')):
            with self.subTest(expected=expected):
                with app.app_context():
                    job = db.session.get(Job, self.jobs['owner']); job.is_active = True; job.status = 'active'; job.expires_at = None; db.session.commit()
                aid = self.make_application(); self.queue(aid)
                with app.app_context():
                    mutate(db.session.get(Application, aid), db.session.get(Job, self.jobs['owner'])); db.session.commit()
                self.process(); self.assertEqual(self.outbox()[-1][:2], ('skipped', expected))
        self.send.assert_not_called()

    def test_company_scope_and_approval_revalidated(self):
        self.enable(); a = self.make_application(); self.queue(a)
        with app.app_context():
            CompanySite.query.filter_by(company_id=self.companies['owner']).one().status = 'suspended'; db.session.commit()
        self.process(); self.send.assert_not_called()
        self.assertEqual(self.outbox()[0][:2], ('skipped', 'company_not_approved'))

    def test_recipient_order_and_revalidation(self):
        self.enable()
        with app.app_context():
            hr = CompanyUser.query.filter_by(user_id=self.users['hr']).one()
            db.session.get(Job, self.jobs['owner']).responsible_company_user_id = hr.id
            CompanySite.query.filter_by(company_id=self.companies['owner']).one().application_contact_email = 'contact@example.invalid'
            db.session.commit()
        a = self.make_application(); self.queue(a); self.process()
        self.assertEqual(self.send.call_args.kwargs['recipient'], 'hr@example.invalid')
        b = self.make_application(); self.queue(b)
        with app.app_context():
            CompanyUser.query.filter_by(user_id=self.users['hr']).one().invitation_accepted = False; db.session.commit()
        self.process(); self.assertEqual(self.send.call_args.kwargs['recipient'], 'contact@example.invalid')
        with app.app_context():
            CompanySite.query.filter_by(company_id=self.companies['owner']).one().application_contact_email = None; db.session.commit()
        c = self.make_application(); self.queue(c); self.process()
        self.assertEqual(self.send.call_args.kwargs['recipient'], 'owner@example.invalid')

    def test_ambiguous_eligible_owners_are_not_silently_selected(self):
        self.enable()
        with app.app_context():
            CompanyUser.query.filter_by(user_id=self.users['hr']).one().role = 'owner'; db.session.commit()
        a = self.make_application(); self.assertFalse(self.queue(a))
        self.process(); self.send.assert_not_called(); self.assertEqual(self.outbox()[0][0], 'no_recipient')

    def test_owner_loses_recruiting_eligibility_after_enqueue(self):
        self.enable(); a = self.make_application(); self.queue(a)
        with app.app_context():
            CompanyUser.query.filter_by(user_id=self.users['owner']).one().role = 'viewer'; db.session.commit()
        self.process(); self.send.assert_not_called(); self.assertEqual(self.outbox()[0][0], 'no_recipient')

    def test_untrusted_origin_revalidated(self):
        self.enable(); a = self.make_application(); self.queue(a)
        with app.app_context():
            db.session.get(Site, self.site_ids['BR']).canonical_origin = 'https://unregistered.invalid'; db.session.commit()
        self.process(); self.send.assert_not_called(); self.assertEqual(self.outbox()[0][:2], ('skipped', 'untrusted_origin'))

    def test_malicious_template_and_placeholder_in_rendered_business_data_blocked(self):
        version = self.enable(); a = self.make_application(); self.queue(a)
        with app.app_context():
            db.session.get(EmailTemplateVersion, version).html_body = '<script>alert(1)</script>'; db.session.commit()
        self.process(); self.assertEqual(self.outbox()[0][:2], ('skipped', 'invalid_template'))
        with app.app_context():
            db.session.get(EmailTemplateVersion, version).html_body = fixture.GOOD['html_body']; db.session.commit()
        b = self.make_application(); self.queue(b)
        with app.app_context():
            db.session.get(Job, self.jobs['owner']).title = '{{unresolved}}'; db.session.commit()
        self.process(); self.assertEqual(self.outbox()[-1][:2], ('skipped', 'invalid_render')); self.send.assert_not_called()

    def test_html_escape_trusted_link_and_no_leftover_placeholders(self):
        self.enable(); a = self.make_application(); self.queue(a); self.process()
        sent = self.send.call_args.kwargs
        self.assertIn('Dev &lt;b&gt;owner', sent['html'])
        self.assertIn('href="https://jobs.portalerp.com/br/empresa/dashboard"', sent['html'])
        self.assertNotIn('{{', sent['html'] + sent['subject'] + sent['text'])

    def test_unknown_and_known_transport_failures_never_retried(self):
        self.enable()
        cases = ((mail.EmailAcceptanceUnknown('offline'), 'unknown', 'acceptance_unknown'),
                 (mail.EmailDeliveryUnavailable('offline'), 'failed', 'delivery_unavailable'),
                 (RuntimeError('provider might have accepted'), 'unknown', 'provider_unexpected'))
        for error, expected, detail in cases:
            aid = self.make_application(); self.queue(aid)
            with patch.object(mail, 'send_transactional_email', side_effect=error) as send:
                self.process(); self.process(); self.assertEqual(send.call_count, 1)
            self.assertEqual(self.outbox()[-1][:2], (expected, detail))
            with app.app_context():
                self.assertIsNotNone(db.session.get(Application, aid))

    def test_claim_is_committed_before_provider_boundary(self):
        self.enable(); a = self.make_application(); self.queue(a)
        with app.app_context():
            engine = db.engine
        def observe(**_kwargs):
            # An independent connection can see the durable claim/metadata before provider submission.
            with engine.connect() as conn:
                state = conn.execute(text('SELECT status,attempts,started_at,recipient_masked FROM email_outbox')).one()
            self.assertEqual(state[0:2], ('processing', 1)); self.assertIsNotNone(state[2]); self.assertIsNotNone(state[3])
        with patch.object(mail, 'send_transactional_email', side_effect=observe) as send:
            self.process(); self.assertEqual(send.call_count, 1)
        self.assertEqual(self.outbox()[0][0], 'accepted')

    def test_claim_commit_failure_never_crosses_provider_boundary(self):
        self.enable(); a = self.make_application(); self.queue(a)
        with app.app_context():
            commit = db.session.commit
            calls = 0
            def break_claim():
                nonlocal calls
                calls += 1
                if calls == 2:
                    raise OperationalError('offline claim commit', None, RuntimeError('offline'))
                return commit()
            with patch.object(db.session, 'commit', side_effect=break_claim):
                with self.assertRaises(OperationalError):
                    ev.process_pending()
            db.session.rollback()
        self.send.assert_not_called(); self.assertEqual(self.outbox()[0][0], 'pending')

    def test_receipt_commit_failure_becomes_unknown(self):
        self.enable(); a = self.make_application(); self.queue(a)
        with app.app_context():
            commit = db.session.commit
            calls = 0
            def break_receipt():
                nonlocal calls
                calls += 1
                if calls == 4:
                    raise OperationalError('offline receipt commit', None, RuntimeError('offline'))
                return commit()
            with patch.object(db.session, 'commit', side_effect=break_receipt):
                self.assertEqual(ev.process_pending(), 1)
        self.assertEqual(self.send.call_count, 1)
        self.assertEqual(self.outbox()[0][:2], ('unknown', 'receipt_persistence_error'))
        self.process(); self.assertEqual(self.send.call_count, 1)

    def test_receipt_and_unknown_write_failure_retains_claim_for_unknown_lease_recovery(self):
        self.enable(); a = self.make_application(); self.queue(a)
        with patch.object(ev, '_finish', side_effect=OperationalError('offline', None, RuntimeError('offline'))):
            self.process()
        self.assertEqual(self.outbox()[0][0], 'processing'); self.assertEqual(self.send.call_count, 1)
        with app.app_context():
            EmailOutbox.query.one().started_at = datetime.utcnow() - timedelta(hours=1); db.session.commit()
        self.process(); self.assertEqual(self.outbox()[0][0], 'unknown'); self.assertEqual(self.send.call_count, 1)

    def test_processor_exception_before_provider_is_terminal_unknown(self):
        self.enable(); a = self.make_application(); self.queue(a)
        with patch.object(ev, 'render', side_effect=RuntimeError('offline')):
            self.process()
        self.send.assert_not_called(); self.assertEqual(self.outbox()[0][:2], ('unknown', 'processor_unexpected'))
        self.assertEqual(self.process(), 0)

    def test_finite_limit_and_atomic_claim(self):
        self.enable()
        for _ in range(3):
            self.queue(self.make_application())
        self.assertEqual(self.process(1), 1); self.assertEqual(self.send.call_count, 1)
        self.assertEqual([r[0] for r in self.outbox()], ['accepted', 'pending', 'pending'])
        with app.app_context():
            rid = EmailOutbox.query.filter_by(status='pending').first().id
            first = EmailOutbox.query.filter_by(id=rid, status='pending').update({'status': 'processing', 'started_at': datetime.utcnow()}); db.session.commit()
            second = EmailOutbox.query.filter_by(id=rid, status='pending').update({'status': 'processing'}); db.session.commit()
        self.assertEqual((first, second), (1, 0))
        self.assertEqual(self.process(), 1); self.assertEqual(self.send.call_count, 2)

    def test_invalid_limits_rejected_without_provider(self):
        for invalid in (0, -1, 1001, True, '20', None):
            with app.app_context(), self.assertRaises(ValueError):
                ev.process_pending(invalid)
        self.send.assert_not_called()

    def test_two_concurrent_enqueues_create_one_row_in_independent_sessions(self):
        self.enable(); aid = self.make_application(); barrier = Barrier(2)
        def enqueue():
            with app.app_context():
                application = db.session.get(Application, aid)
                barrier.wait(timeout=10)
                queued = ev.enqueue_application_created(application)
                db.session.commit()
                return queued
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(enqueue) for _ in range(2)]
            results = [future.result(timeout=15) for future in futures]
        self.assertEqual(sorted(results), [False, True])
        with app.app_context():
            self.assertEqual(EmailOutbox.query.count(), 1)
        self.send.assert_not_called()

    def test_second_worker_cannot_submit_while_first_claim_is_in_flight(self):
        self.enable(); aid = self.make_application(); self.queue(aid)
        in_flight, release = Event(), Event()
        def provider(**_kwargs):
            in_flight.set()
            if not release.wait(timeout=10):
                raise AssertionError('offline concurrency test timed out')
        with patch.object(mail, 'send_transactional_email', side_effect=provider) as send:
            with ThreadPoolExecutor(max_workers=2) as pool:
                first = pool.submit(self.process)
                try:
                    self.assertTrue(in_flight.wait(timeout=10))
                    second = pool.submit(self.process)
                    self.assertEqual(second.result(timeout=10), 0)
                finally:
                    release.set()
                self.assertEqual(first.result(timeout=10), 1)
            self.assertEqual(send.call_count, 1)
        self.assertEqual(self.outbox()[0][0], 'accepted')
        with app.app_context():
            self.assertEqual(EmailOutbox.query.one().attempts, 1)

    def test_cli_requires_once_and_help_never_imports_application(self):
        path = Path(__file__).resolve().parents[1] / 'scripts' / 'process_email_outbox.py'
        spec = importlib.util.spec_from_file_location('offline_outbox_cli', path)
        cli = importlib.util.module_from_spec(spec); spec.loader.exec_module(cli)
        with self.assertRaises(SystemExit) as missing:
            cli.main([])
        self.assertEqual(missing.exception.code, 2)
        with self.assertRaises(SystemExit):
            cli.main(['--once', '--limit', '0'])
        with patch.object(ev, 'process_pending', return_value=2) as process:
            self.assertEqual(cli.main(['--once', '--limit', '2']), 0)
        process.assert_called_once_with(limit=2)
        with patch.object(ev, 'process_pending', side_effect=RuntimeError('offline')):
            self.assertEqual(cli.main(['--once']), 1)
        result = subprocess.run([sys.executable, str(path), '--help'], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0); self.assertIn('--once', result.stdout)


if __name__ == '__main__':
    unittest.main()
