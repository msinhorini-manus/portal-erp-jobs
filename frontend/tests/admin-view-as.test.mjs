import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const read = path => readFile(new URL(path, import.meta.url), 'utf8')
const source = await read('../src/pages/admin/AdminViewAs.jsx')
const app = await read('../src/App.jsx')
const companies = await read('../src/pages/admin/AdminCompaniesContent.jsx')
const candidates = await read('../src/pages/admin/AdminCandidatesContent.jsx')
const locales = await Promise.all(['pt-BR', 'en-US', 'es-ES'].map(async lang => JSON.parse(await read(`../src/locales/${lang}.json`)).adminViewAs))
const keys = object => Object.entries(object).flatMap(([key, value]) => typeof value === 'object' ? keys(value).map(child => `${key}.${child}`) : [key]).sort()
test('Fullscreen routes use Admin guard and entry buttons require capability', () => {
  assert.match(app, /path="\/admin\/visao\/empresa\/:id" element=\{<ProtectedRoute requiredType="admin"><AdminViewAs kind="company"/)
  assert.match(app, /path="\/admin\/visao\/candidato\/:id" element=\{<ProtectedRoute requiredType="admin"><AdminViewAs kind="candidate"/)
  assert.match(companies, /!editMode && capabilities\.can_view_accounts_as/)
  assert.match(candidates, /canViewAccountsAs && <Link to=\{`\/admin\/visao\/candidato/)
  assert.match(source, /if \(!capabilities\.can_view_accounts_as\) throw/)
})
test('View has only GET requests, no editing, session mutation, CV links or impersonation', () => {
  assert.match(source, /method: 'GET'/)
  assert.doesNotMatch(source, /method: '(POST|PUT|PATCH|DELETE)'|setItem|removeItem|resume_url|invitation_token|onSubmit|<form|<input/)
  assert.match(source, /admin\/\$\{collection\}\/\$\{id\}\/view/)
  assert.match(source, /CardContent/)
})
test('AbortController, no-store, scoped dates and denied/not-found/error/loading/empty states', () => {
  assert.match(source, /new AbortController/)
  assert.match(source, /controller\.abort\(\)/)
  assert.match(source, /cache: 'no-store'/)
  assert.match(source, /timeZone: data\.site\.timezone/)
  for (const state of ['forbidden','notFound','unauthorized','error','loading','empty']) assert.ok(source.includes(`'${state}'`))
})
test('All entrypoints initialize i18n and new namespace has complete PT EN ES parity', () => {
  for (const text of [source, companies, candidates]) assert.match(text, /import '@\/i18n\.js'/)
  assert.deepEqual(keys(locales[0]),keys(locales[1])); assert.deepEqual(keys(locales[0]),keys(locales[2]))
  for (const dict of locales) {
    for (const key of source.matchAll(/tr\('([A-Za-z]+)'\)/g)) assert.ok(dict[key[1]], key[1])
    assert.equal(dict.statuses.accepted,dict.statuses.approved)
    assert.ok(dict.banner && dict.back && dict.resumeHelp && dict.notStored)
  }
})
test('Fixed read-only banner and responsive cards, only safe navigation and pagination', () => {
  assert.match(source, /fixed inset-x-0 top-0/)
  assert.match(source, /data-testid="admin-view-as"/)
  assert.match(source, /min-w-0/)
  assert.match(source, /pt-36 sm:px-6 sm:pt-28/)
  assert.match(source, /<Link to=\{back\}/)
  assert.match(source, /rel="noopener noreferrer"/)
  assert.match(source, /setPage\(page \+ 1\)/)
})
