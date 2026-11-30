import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  ADMIN_LOGIN_COUNTRIES, adminCountryName, adminCountryPrefix, adminCountryStatus,
  canActivateCountry, canDeactivateCountry, countryActivationMessage,
  createAdminCountriesClient, formatCountryActivationDate,
} from '../src/lib/admin-countries.js'
import { appFetch, setRegionalRuntime } from '../src/lib/regional-runtime.js'

const site = (code = 'MX', active = false) => ({ code, name: 'México', is_active: active, domains: [{ hostname: 'jobs.portalerp.com', url_prefix: '/mx' }] })
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const store = { getItem: key => key === 'authToken' ? 'synthetic-admin-token' : null }

test('Admin login country options are exactly the requested list and country prefixes are validated', () => {
  assert.deepEqual(ADMIN_LOGIN_COUNTRIES.map(country => country.code), ['BR', 'MX', 'AR', 'CL', 'CO', 'PT', 'ES', 'US'])
  assert.deepEqual(ADMIN_LOGIN_COUNTRIES.map(country => country.name), ['Brasil', 'México', 'Argentina', 'Chile', 'Colômbia', 'Portugal', 'Espanha', 'Estados Unidos'])
  assert.equal(adminCountryPrefix('MX'), '/mx')
  assert.equal(adminCountryPrefix('ZZ'), '/zz')
  for (const code of ['mx', 'MEX', 'M1', '/MX', 'MX/../BR', undefined]) assert.throws(() => adminCountryPrefix(code))
  assert.equal(adminCountryName({ code: 'US', name: 'United States' }), 'Estados Unidos')
  assert.equal(adminCountryName({ code: 'ZZ', name: 'País de teste' }), 'País de teste')
})

test('Country status distinguishes active, prepared prelaunch and unprepared with no domains', () => {
  assert.equal(adminCountryStatus(site('MX', true)), 'Ativo')
  assert.equal(adminCountryStatus(site()), 'Pré-lançamento')
  assert.equal(adminCountryStatus({ ...site(), domains: [] }), 'Não preparado')
  assert.equal(adminCountryStatus({ ...site(), domains: undefined }), 'Não preparado')
})

test('Activation requires server readiness for that exact country and Brazil cannot be deactivated', () => {
  assert.equal(canActivateCountry(site()), false)
  assert.equal(canActivateCountry(site(), { site: site(), can_activate: false }), false)
  assert.equal(canActivateCountry(site(), { site: site('AR'), can_activate: true }), false)
  assert.equal(canActivateCountry(site(), { site: site(), can_activate: 'true' }), false)
  assert.equal(canActivateCountry(site(), { site: site(), can_activate: true }), true)
  assert.equal(canActivateCountry(site('MX', true), { site: site(), can_activate: true }), false)
  assert.equal(canDeactivateCountry(site('BR', true)), false)
  assert.equal(canDeactivateCountry(site()), false)
  assert.equal(canDeactivateCountry(site('MX', true)), true)
  assert.match(countryActivationMessage(site()), /O país ficará visível ao público em https:\/\/jobs\.portalerp\.com\/mx, entrará no sitemap e no seletor de países\./)
})

test('Activation date formatting is pt-BR in the country timezone, with UTC legacy timestamps', () => {
  assert.equal(formatCountryActivationDate(null), 'Nunca ativado')
  assert.equal(formatCountryActivationDate('bad-date'), 'Data indisponível')
  assert.equal(formatCountryActivationDate('2026-11-29T15:00:00Z', 'America/Sao_Paulo'), '29/11/2026, 12:00')
  assert.equal(formatCountryActivationDate('2026-11-29T15:00:00', 'America/Sao_Paulo'), '29/11/2026, 12:00')
  assert.equal(formatCountryActivationDate('2026-11-29T15:00:00Z', 'invalid-zone'), 'Data indisponível')
})

test('Countries client uses current regional appFetch, Bearer token, exact methods and no prepare body', async () => {
  setRegionalRuntime({ prefix: '/br', basename: '', site: { code: 'BR' }, admin: true })
  const calls = []
  const client = createAdminCountriesClient({ storage: store, fetch: (url, options) => appFetch(url, options, { storage: store, fetch: async (...args) => { calls.push(args); return reply({ sites: [], site: site() }) } }) })
  const signal = new AbortController().signal
  await client.list({ signal })
  await client.readiness('MX', { signal })
  await client.prepare('MX', { signal })
  await client.setActive('MX', true, { signal })
  await client.setActive('MX', false, { signal })
  assert.deepEqual(calls.map(([url]) => url), ['/br/api/admin/sites', '/br/api/admin/sites/MX/readiness', '/br/api/admin/sites/MX/prepare', '/br/api/admin/sites/MX', '/br/api/admin/sites/MX'])
  assert.deepEqual(calls.map(([, options]) => options.method || 'GET'), ['GET', 'GET', 'POST', 'PATCH', 'PATCH'])
  assert.equal(calls[2][1].body, undefined)
  assert.equal(calls[3][1].body, '{"is_active":true}')
  assert.equal(calls[4][1].body, '{"is_active":false}')
  for (const [, options] of calls) {
    assert.equal(options.headers.Authorization, 'Bearer synthetic-admin-token')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.credentials, 'same-origin')
    assert.equal(options.signal, signal)
    assert.equal('X-Regional-Prefix' in options.headers, false)
  }
  assert.throws(() => client.prepare('MX/../BR'))
  assert.throws(() => client.setActive('BR', false), /Brasil não pode/)
  assert.throws(() => client.setActive('MX', 1))
  assert.equal(calls.length, 5)
})

test('Countries client distinguishes platform 403 and preserves backend readiness errors', async () => {
  for (const [status, payload, message] of [[403, { error: 'Forbidden' }, 'Somente administradores da plataforma.'], [400, { error: 'Cadastre uma empresa aprovada.' }, 'Cadastre uma empresa aprovada.'], [409, { error: { message: 'Conflito de configuração.' } }, 'Conflito de configuração.']]) {
    const client = createAdminCountriesClient({ storage: store, fetch: async () => reply(payload, status) })
    await assert.rejects(client.setActive('MX', true), error => error.status === status && error.message === message)
  }
  const controller = new AbortController()
  controller.abort()
  const error = new DOMException('Canceled', 'AbortError')
  const client = createAdminCountriesClient({ storage: store, fetch: async () => { throw error } })
  await assert.rejects(client.list({ signal: controller.signal }), thrown => thrown === error)
})

test('Admin integration uses protected countries route, platform menu and country-aware full reload login', async () => {
  const read = path => readFile(new URL(`../src/${path}`, import.meta.url), 'utf8')
  const app = await read('App.jsx')
  const sidebar = await read('components/admin/AdminSidebar.jsx')
  const layout = await read('components/admin/AdminLayout.jsx')
  const login = await read('pages/admin/AdminLoginPage.jsx')
  assert.match(app, /path="\/admin\/paises" element=\{<AdminCountriesContent/)
  assert.match(sidebar, /platformAdmin \? \[\{ path: '\/admin\/paises', icon: Globe, label: 'Países'/)
  assert.match(layout, /const site = getRegionalRuntime\(\)\.site/)
  assert.match(layout, /site\?\.is_active === false/)
  assert.match(layout, /Pré-lançamento: este país está fechado ao público\. Só administradores da plataforma veem estes dados\./)
  assert.match(layout, /onClick=\{handleLogout\}[^>]*>Trocar país/)
  assert.match(login, /const context = getRegionalRuntime\(\)/)
  assert.match(login, /context\.basename && ADMIN_LOGIN_COUNTRIES\.some/)
  assert.match(login, /htmlFor="admin-country"[^>]*>País/)
  assert.match(login, /appFetch\(`\$\{adminCountryPrefix\(countryCode\)\}\/api\/auth\/login\/admin`/)
  assert.match(login, /window\.location\.assign\('\/admin'\)/)
  assert.doesNotMatch(login, /navigate\('\/admin'\)/)
  assert.match(login, /site_code: data\.site_code/)
  assert.match(login, /setError\(`\$\{countryName\}: \$\{message\}`\)/)
})
