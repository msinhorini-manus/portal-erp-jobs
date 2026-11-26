import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const source = await readFile(new URL('../src/pages/admin/AdminCompanyAccess.jsx', import.meta.url), 'utf8')
const parent = await readFile(new URL('../src/pages/admin/AdminCompaniesContent.jsx', import.meta.url), 'utf8')
const accept = await readFile(new URL('../src/pages/CompanyInvitationPage.jsx', import.meta.url), 'utf8')
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
const locales = await Promise.all(['pt-BR', 'en-US', 'es-ES'].map(async locale => JSON.parse(await readFile(new URL(`../src/locales/${locale}.json`, import.meta.url), 'utf8'))))
function keys(object, prefix = '') {
  return Object.entries(object).flatMap(([key, value]) => typeof value === 'object' ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`]).sort()
}
test('Access section requires capability and approved site; separate from editing', () => {
  assert.match(parent, /!editMode && capabilities\.can_manage_company_access/)
  assert.match(parent, /approved=\{selected\.site_status === 'approved'\}/)
  assert.match(source, /if \(approved\) load\(controller\.signal\)/)
})
test('Both entrypoints initialize i18n; PT EN ES contain identical complete key sets', () => {
  for (const text of [source, accept]) assert.match(text, /import '@\/i18n\.js'/)
  for (const namespace of ['adminCompanyAccess', 'companyInvitation']) {
    assert.deepEqual(keys(locales[0][namespace]), keys(locales[1][namespace]))
    assert.deepEqual(keys(locales[0][namespace]), keys(locales[2][namespace]))
  }
  for (const dictionary of locales) {
    assert.match(dictionary.adminCompanyAccess.manualWarning, /72h/)
    assert.deepEqual(Object.keys(dictionary.adminCompanyAccess.roles), ['owner', 'admin', 'hr', 'viewer'])
  }
})
test('Portal modal avoids nesting invitation form inside company editor and traps keyboard focus', () => {
  assert.match(source, /createPortal/)
  assert.match(source, /document\.body/)
  assert.match(source, /aria-modal="true"/)
  assert.match(source, /e\.key === 'Escape'/)
  assert.match(source, /e\.key !== 'Tab'/)
  assert.match(source, /prior\?\.focus\(\)/)
  assert.match(source, /e\.preventDefault\(\); e\.stopPropagation\(\)/)
  assert.match(source, /if \(guarded\.current\) return/)
})
test('API loads and mutations are abortable and no-store; dates use server site timezone', () => {
  assert.match(source, /new AbortController\(\)/)
  assert.match(source, /return \(\) => controller\.abort\(\)/)
  assert.match(source, /cache: 'no-store'/)
  assert.match(source, /signal: active\.current\.signal/)
  assert.match(source, /timeZone: data\.site\.timezone/)
  assert.match(source, /navigator\.clipboard\.writeText\(link\)/)
})
test('Public invitation route uses existing company-team acceptance, no admin token, legal consents and password confirmation', () => {
  assert.match(app, /path="\/empresa\/convite\/:token" element=\{<CompanyInvitationPage \/>\}/)
  assert.match(accept, /\/api\/company-team\/invitations\//)
  assert.doesNotMatch(accept, /Authorization|authToken/)
  assert.match(accept, /accept_terms: terms, accept_privacy: privacy/)
  assert.match(accept, /password !== confirmation/)
  assert.match(accept, /window\.history\.replaceState/)
  assert.match(accept, /to="\/empresa\/login"/)
})
