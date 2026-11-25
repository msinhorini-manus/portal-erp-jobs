#!/usr/bin/env python3
"""Actual React editor tests, all requests intercepted; no HTTP service or real e-mail.

Build: CAS_NODE_MODULES=/path/to/lab/tools/node_modules node tests/admin-emails-editor.build.mjs /path/to/lab/editor.js
Run: python3 tests/admin-emails-editor.browser.py --bundle /path/to/lab/editor.js --out /path/to/lab/result.json
"""
import argparse
import copy
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--bundle', required=True)
parser.add_argument('--out', required=True)
parser.add_argument('--chromium', default='/usr/bin/chromium')
args = parser.parse_args()
bundle = Path(args.bundle).read_text()
checks = []
base_version = {'id': 11, 'version_no': 1, 'status': 'draft', 'subject': 'Texto inicial',
                'html_body': '<p>HTML inicial</p>', 'text_body': 'Corpo inicial', 'created_at': '2026-11-25T12:00:00Z'}

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=args.chromium, headless=True, args=['--no-sandbox'])
    for mode in ('editable-preview', 'readonly-preview', 'save-conflict', 'preview-conflict', 'publish', 'publish-conflict', 'save-validation',
                 'readonly-publish', 'locale-guard', 'tab-retains-edit', 'pending-preview', 'preview-en', 'preview-es'):
        context = browser.new_context()
        page = context.new_page()
        writes, previews, publishes, requests, errors, pending = [], [], [], [], [], []
        template = {'id': 7, 'event_key': 'application.created.company', 'locale': 'pt-BR', 'name': 'Aviso',
                    'is_active': True, 'revision': 3, 'draft': copy.deepcopy(base_version), 'published': None}
        readonly = mode.startswith('readonly')
        caps = {'edit': not readonly, 'publish': True, 'rules': False}
        catalog = {'site': 'BR', 'default_locale': 'pt-BR', 'locales': ['pt-BR', 'en-US', 'es-ES'],
                   'site_allowed': True, 'master_switch': False, 'capabilities': caps,
                   'events': [{'event_key': template['event_key'], 'variables': [], 'defaults': {}}]}
        page.on('pageerror', lambda error: errors.append(str(error)))

        def respond(route, body, status=200):
            route.fulfill(status=status, content_type='application/json', body=json.dumps(body))

        def intercept(route):
            request = route.request
            if request.url == 'https://editor.invalid/':
                route.fulfill(content_type='text/html', body='<html><body><div id="root"></div></body></html>')
                return
            prefix = 'https://editor.invalid/br/api/admin/emails'
            assert request.url.startswith(prefix), 'Unmocked request blocked: ' + request.url
            path = request.url[len(prefix):].split('?')[0]
            requests.append((request.method, path))
            if request.method == 'GET' and path == '/catalog':
                respond(route, catalog)
            elif request.method == 'GET' and path == '/templates':
                respond(route, {'templates': [copy.deepcopy(template)]})
            elif request.method == 'GET' and path == '/templates/7/versions':
                respond(route, {'versions': [copy.deepcopy(template['draft'] or template['published'])]})
            elif request.method == 'GET' and path == '/rules':
                respond(route, {'rules': []})
            elif request.method == 'PUT' and path == '/templates/application.created.company/pt-BR':
                body = request.post_data_json
                writes.append(body)
                assert body['expected_revision'] == template['revision']
                assert 'expected_version_id' not in body
                if mode == 'save-validation':
                    respond(route, {'code': 'invalid_content', 'error': 'Invalid', 'problems': [{'field': 'subject', 'code': 'invalid_subject'}]}, 422)
                    return
                if mode == 'save-conflict':
                    template['revision'] += 1
                    template['draft']['subject'] = 'Texto de outra pessoa'
                    respond(route, {'code': 'revision_conflict', 'error': 'Conflict', 'template': copy.deepcopy(template)}, 409)
                    return
                template['revision'] += 1
                for field in ('subject', 'html_body', 'text_body'):
                    template['draft'][field] = body[field]
                result = {'template': copy.deepcopy(template)}
                if mode == 'pending-preview':
                    pending.append((route, result))
                else:
                    respond(route, result)
            elif request.method == 'POST' and path == '/templates/7/preview':
                body = request.post_data_json
                previews.append(body)
                assert body['expected_revision'] == template['revision']
                if mode == 'preview-conflict':
                    template['revision'] += 1
                    template['draft']['subject'] = 'Texto posterior de outra pessoa'
                    respond(route, {'code': 'revision_conflict', 'error': 'Conflict', 'template': copy.deepcopy(template)}, 409)
                else:
                    version = template['draft'] or template['published']
                    respond(route, {'subject': version['subject'], 'html': version['html_body'], 'text': version['text_body'],
                                    'notice': 'preview_fictitious_no_email_sent', 'revision': template['revision']})
            elif request.method == 'POST' and path == '/templates/7/publish':
                body = request.post_data_json
                publishes.append(body)
                assert body == {'version_id': 11, 'expected_revision': template['revision']}
                if mode == 'publish-conflict':
                    template['revision'] += 1
                    template['draft']['subject'] = 'Texto concorrente à publicação'
                    respond(route, {'code': 'revision_conflict', 'error': 'Conflict', 'template': copy.deepcopy(template)}, 409)
                    return
                template['revision'] += 1
                template['published'] = template['draft']
                template['published']['status'] = 'published'
                template['draft'] = None
                respond(route, {'template': copy.deepcopy(template)})
            else:
                raise AssertionError('Unexpected test-only operation: ' + request.method + ' ' + path)

        page.route('**/*', intercept)
        language = 'en-US' if mode == 'preview-en' else 'es-ES' if mode == 'preview-es' else 'pt-BR'
        page.goto('https://editor.invalid/', wait_until='domcontentloaded')
        page.evaluate('(language) => { window.__fixtureLanguage = language }', language)
        page.add_script_tag(content=bundle)
        field_label = {'pt-BR': 'Assunto', 'en-US': 'Subject', 'es-ES': 'Asunto'}[language]
        preview_label = {'pt-BR': 'Prévia', 'en-US': 'Preview', 'es-ES': 'Vista previa'}[language]
        subject = page.get_by_role('textbox', name=field_label, exact=True)
        subject.wait_for()
        page.wait_for_function('document.querySelector("input")?.value === "Texto inicial" && !document.querySelector("input")?.disabled')
        preview_button = page.get_by_role('button', name=preview_label, exact=True)
        if not readonly:
            subject.fill('Texto local atual')
        if mode in ('publish', 'readonly-publish', 'publish-conflict'):
            page.get_by_role('button', name='Publicar', exact=True).click()
            page.get_by_role('button', name='Confirmar publicação', exact=True).click()
            page.wait_for_function('document.querySelector("input") && !document.querySelector("input").disabled')
            assert len(publishes) == 1 and len(writes) == (0 if readonly else 1)
            assert publishes[0]['expected_revision'] == (3 if readonly else 4)
            assert subject.input_value() == ('Texto inicial' if readonly else 'Texto local atual')
            if mode == 'publish-conflict':
                page.get_by_role('button', name='Descartar texto local e recarregar', exact=True).wait_for()
                assert page.get_by_role('button', name='Salvar rascunho', exact=True).is_disabled()
                assert len([request for request in requests if request == ('GET', '/templates')]) == 1
        elif mode == 'save-validation':
            page.get_by_role('button', name='Salvar rascunho', exact=True).click()
            page.get_by_role('alert').wait_for()
            assert subject.input_value() == 'Texto local atual' and len(writes) == 1
            assert not page.get_by_role('button', name='Salvar rascunho', exact=True).is_disabled()
            assert not previews and not publishes
        elif mode == 'locale-guard':
            page.once('dialog', lambda dialog: dialog.dismiss())
            page.get_by_role('button', name='en-US', exact=False).click()
            assert subject.input_value() == 'Texto local atual'
            assert page.get_by_role('button', name='pt-BR', exact=False).get_attribute('aria-pressed') == 'true'
            assert not writes
        elif mode == 'tab-retains-edit':
            page.get_by_role('tab', name='Regras', exact=True).click()
            page.get_by_role('tab', name='Modelos', exact=True).click()
            assert subject.input_value() == 'Texto local atual' and not writes
        else:
            if mode == 'save-conflict':
                page.get_by_role('button', name='Salvar rascunho', exact=True).click()
            else:
                preview_button.click()
            if mode == 'pending-preview':
                page.wait_for_timeout(100)
                assert len(writes) == 1 and len(pending) == 1 and not previews
                assert subject.is_disabled() and preview_button.is_disabled()
                preview_button.evaluate('(button) => { button.click(); button.click() }')
                assert len(writes) == 1
                route, body = pending.pop()
                respond(route, body)
            if mode in ('save-conflict', 'preview-conflict'):
                page.get_by_role('button', name='Descartar texto local e recarregar', exact=True).wait_for()
                assert subject.input_value() == 'Texto local atual'
                assert page.get_by_role('button', name='Salvar rascunho', exact=True).is_disabled()
                assert len([request for request in requests if request == ('GET', '/templates')]) == 1
                page.get_by_text('Conteúdo atual no servidor', exact=False).click()
                expected_server = 'Texto de outra pessoa' if mode == 'save-conflict' else 'Texto posterior de outra pessoa'
                assert page.get_by_text(expected_server, exact=True).is_visible()
                page.once('dialog', lambda dialog: dialog.dismiss())
                page.get_by_role('button', name='Descartar texto local e recarregar', exact=True).click()
                assert subject.input_value() == 'Texto local atual'
                page.once('dialog', lambda dialog: dialog.accept())
                page.get_by_role('button', name='Descartar texto local e recarregar', exact=True).click()
                page.wait_for_function('(expected) => document.querySelector("input")?.value === expected', arg=expected_server)
                assert not page.get_by_role('button', name='Salvar rascunho', exact=True).is_disabled()
            else:
                page.locator('iframe').wait_for()
                assert len(writes) == (0 if readonly else 1)
                assert len(previews) == 1
                assert subject.input_value() == ('Texto inicial' if readonly else 'Texto local atual')
                if readonly:
                    assert subject.get_attribute('readonly') is not None
                else:
                    assert writes[0]['subject'] == 'Texto local atual'
                    assert writes[0]['expected_revision'] == 3 and previews[0]['expected_revision'] == 4
        assert not errors, errors
        checks.append({'scenario': mode, 'passed': True, 'writes': len(writes), 'previews': len(previews), 'publishes': len(publishes)})
        context.close()
    browser.close()
report = {'passed': True, 'scenarios': checks, 'production_requests': 0, 'real_sends': 0, 'services_started': 0}
Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(report, ensure_ascii=False))
