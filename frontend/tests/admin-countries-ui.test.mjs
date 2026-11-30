// In-memory JSX transform and synthetic hooks, following import-preview-ui.test.mjs.
// Tests real component events and SSR text, not browser layout/focus or live backend.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { transformWithEsbuild } from 'vite'
import { renderToStaticMarkup } from 'react-dom/server'
import { setRegionalRuntime } from '../src/lib/regional-runtime.js'

const require = createRequire(import.meta.url)
const hooksKey = '__adminCountryTestHooks'
async function component(filename) {
  const source = await readFile(new URL(`../src/pages/admin/${filename}`, import.meta.url), 'utf8')
  const transformed = await transformWithEsbuild(source, filename, { loader: 'jsx', jsx: 'automatic' })
  let code = transformed.code.replace(/import \{[^}]+\} from "react";/, `const useState=(...a)=>globalThis.${hooksKey}.useState(...a); const useRef=(...a)=>globalThis.${hooksKey}.useRef(...a); const useEffect=(...a)=>globalThis.${hooksKey}.useEffect(...a);`)
  // require.resolve selects Radix's CJS entry; Node exposes its exports through default.
  code = code.replace('import * as Dialog from "@radix-ui/react-dialog";', 'import Dialog from "@radix-ui/react-dialog";')
  for (const name of ['react/jsx-runtime', 'lucide-react', '@radix-ui/react-dialog']) code = code.replaceAll(JSON.stringify(name), JSON.stringify(pathToFileURL(require.resolve(name)).href))
  for (const name of ['admin-countries.js', 'regional-runtime.js']) code = code.replaceAll(JSON.stringify(`@/lib/${name}`), JSON.stringify(new URL(`../src/lib/${name}`, import.meta.url).href))
  code = code.replace(/import \{ useSearchParams \} from "react-router-dom";/, `const useSearchParams=()=>[new URLSearchParams()];`)
  code = code.replace(/import \{ useAuth \} from "[^\"]+";/, `const useAuth=()=>({login:(...a)=>globalThis.${hooksKey}.login(...a)});`)
  return (await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)).default
}
const CountriesPage = await component('AdminCountriesContent.jsx')
const LoginPage = await component('AdminLoginPage.jsx')
function machine(Page, client) {
  const slots = []
  let cursor = 0
  const effects = []
  const cleanups = []
  const loginCalls = []
  globalThis[hooksKey] = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial; return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }] },
    useRef(initial) { const index = cursor++; if (!(index in slots)) slots[index] = { current: initial }; return slots[index] },
    useEffect(fn, deps) { const index = cursor++; const previous = slots[index]; if (!previous || deps.some((dep, i) => !Object.is(dep, previous.deps[i]))) { slots[index] = { deps }; effects.push(fn) } },
    login(...args) { loginCalls.push(args) },
  }
  return {
    render() { cursor = 0; return Page({ client }) },
    effects() { for (const fn of effects.splice(0)) { const cleanup = fn(); if (cleanup) cleanups.push(cleanup) } },
    close() { cleanups.forEach(fn => fn()); delete globalThis[hooksKey] },
    loginCalls,
  }
}
function nodes(root) {
  if (!root || typeof root !== 'object') return []
  return [root, ...(Array.isArray(root.props?.children) ? root.props.children.flat(Infinity) : [root.props?.children]).flatMap(nodes)]
}
function text(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return (Array.isArray(node) ? node : [node.props?.children]).flat(Infinity).map(text).join('')
}
const find = (root, predicate) => nodes(root).find(predicate)
const button = (root, label) => find(root, node => node.type === 'button' && text(node) === label)
const article = (root, code) => find(root, node => node.type === 'article' && node.props['aria-labelledby'] === `country-${code}`)
const settle = async () => { await new Promise(resolve => setImmediate(resolve)) }
const br = { code: 'BR', name: 'Brasil', is_active: true, locale: 'pt-BR', currency_code: 'BRL', timezone: 'America/Sao_Paulo', domains: [{}], activated_at: '2026-11-29T15:00:00Z' }
const mx = { code: 'MX', name: 'México', is_active: false, locale: 'es-MX', currency_code: 'MXN', timezone: 'America/Mexico_City', domains: [], activated_at: null }
const readiness = (ready = true) => ({ site: mx, checks: [{ key: 'domain', label: 'Endereço configurado', ok: ready, detail: ready ? null : 'Prepare o país primeiro.' }], can_activate: ready, admin_has_access: ready, counts: { companies_approved: 2, jobs_total: 5, jobs_active: 3 } })
async function readyMachine(client) {
  setRegionalRuntime({ prefix: '/br', basename: '', site: br, admin: true })
  const app = machine(CountriesPage, client)
  app.render(); app.effects(); await settle()
  return app
}
const basicClient = overrides => ({ list: async () => ({ sites: [br, mx] }), readiness: async () => readiness(), prepare: async () => ({ prepared: true, site: { ...mx, domains: [{}] } }), setActive: async () => ({}), ...overrides })

// Sequential: these synthetic hooks share a single test-global namespace.
test('Countries loading, all statuses and metadata render; activation starts disabled and BR stays protected', async () => {
  const app = machine(CountriesPage, basicClient())
  try {
    assert.match(renderToStaticMarkup(app.render()), /Carregando países/)
    app.effects(); await settle()
    const tree = app.render()
    const html = renderToStaticMarkup(tree)
    for (const value of ['Brasil', 'México', 'BRL', 'MXN', 'es-MX', 'America/Mexico_City', 'Ativo', 'Não preparado', '29/11/2026, 12:00']) assert.ok(html.includes(value))
    assert.equal(button(article(tree, 'MX'), 'Ativar país').props.disabled, true)
    assert.equal(button(article(tree, 'BR'), 'Desativar').props.disabled, true)
    assert.equal(button(article(tree, 'BR'), 'Desativar').props['aria-describedby'], 'br-deactivation-help')
    assert.match(html, /O Brasil não pode ser desativado/)
  } finally { app.close() }
})

test('Platform 403 hides all country actions and presents the required message', async () => {
  const app = await readyMachine(basicClient({ list: async () => { throw Object.assign(new Error('Forbidden'), { status: 403 }) } }))
  try {
    assert.match(renderToStaticMarkup(app.render()), /Somente administradores da plataforma\./)
    assert.equal(find(app.render(), node => node.type === 'article'), undefined)
    assert.equal(button(app.render(), 'Ativar país'), undefined)
  } finally { app.close() }
})

test('Checklist exposes server checks/counts; activation requires explicit dialog and dispatches once', async () => {
  const writes = []
  const app = await readyMachine(basicClient({ setActive: async (...args) => { writes.push(args); await settle(); return {} } }))
  try {
    await button(article(app.render(), 'MX'), 'Ver checklist').props.onClick()
    let tree = app.render()
    const html = renderToStaticMarkup(tree)
    assert.match(html, /Endereço configurado/)
    assert.match(html, /Empresas aprovadas/)
    assert.match(html, /Vagas totais/)
    assert.match(html, /Vagas ativas/)
    assert.match(html, /Servidor confirma: país pronto/)
    assert.equal(button(article(tree, 'MX'), 'Ativar país').props.disabled, false)
    button(article(tree, 'MX'), 'Ativar país').props.onClick({ currentTarget: { focus() {} } })
    tree = app.render()
    assert.equal(writes.length, 0)
    assert.match(text(tree), /O país ficará visível ao público em https:\/\/jobs\.portalerp\.com\/mx, entrará no sitemap e no seletor de países\./)
    const confirm = button(tree, 'Confirmar ativação').props.onClick
    const first = confirm()
    await confirm()
    await first
    assert.equal(writes.length, 1)
    assert.equal(writes[0][0], 'MX')
    assert.equal(writes[0][1], true)
    assert.equal(writes[0][2].signal.aborted, false)
  } finally { app.close() }
})

test('Preparation keeps prelaunch and grants access without sending activation; failed readiness blocks activation', async () => {
  let prepared = false
  const writes = []
  const app = await readyMachine(basicClient({
    list: async () => ({ sites: [br, { ...mx, domains: prepared ? [{}] : [] }] }),
    prepare: async code => { writes.push(['prepare', code]); prepared = true; return { prepared: true, site: { ...mx, domains: [{}] } } },
    readiness: async () => readiness(false),
    setActive: async () => assert.fail('Preparation must not activate'),
  }))
  try {
    await button(article(app.render(), 'MX'), 'Preparar (pré-lançamento)').props.onClick()
    const tree = app.render()
    assert.deepEqual(writes, [['prepare', 'MX']])
    assert.match(renderToStaticMarkup(tree), /Pré-lançamento/)
    assert.match(renderToStaticMarkup(tree), /continua fechado ao público; seu acesso administrativo foi concedido/)
    assert.match(renderToStaticMarkup(tree), /Não OK/)
    assert.match(renderToStaticMarkup(tree), /Prepare o país primeiro/)
    assert.equal(button(article(tree, 'MX'), 'Ativar país').props.disabled, true)
  } finally { app.close() }
})

test('Deactivation has a separate confirmation, sends false and exposes backend error details', async () => {
  const writes = []
  const app = await readyMachine(basicClient({ list: async () => ({ sites: [br, { ...mx, is_active: true, domains: [{}] }] }), setActive: async (...args) => { writes.push(args); throw Object.assign(new Error('Configuração mudou. Consulte o checklist novamente.'), { status: 400 }) } }))
  try {
    button(article(app.render(), 'MX'), 'Desativar').props.onClick({ currentTarget: { focus() {} } })
    assert.equal(writes.length, 0)
    assert.match(text(app.render()), /O país ficará fechado ao público/)
    await button(app.render(), 'Confirmar desativação').props.onClick()
    assert.equal(writes[0][1], false)
    assert.match(text(app.render()), /Configuração mudou. Consulte o checklist novamente/)
  } finally { app.close() }
})

test('A server readiness rejection invalidates the old checklist and disables another activation attempt', async () => {
  let calls = 0
  const app = await readyMachine(basicClient({ setActive: async () => { calls++; throw Object.assign(new Error('O país não está pronto.'), { status: 400 }) } }))
  try {
    await button(article(app.render(), 'MX'), 'Ver checklist').props.onClick()
    button(article(app.render(), 'MX'), 'Ativar país').props.onClick({ currentTarget: { focus() {} } })
    await button(app.render(), 'Confirmar ativação').props.onClick()
    const tree = app.render()
    assert.equal(calls, 1)
    assert.equal(button(article(tree, 'MX'), 'Ativar país').props.disabled, true)
    assert.equal(button(tree, 'Confirmar ativação'), undefined)
    assert.match(renderToStaticMarkup(tree), /O país não está pronto/)
  } finally { app.close() }
})

test('Changing the current session country reloads its shell so prelaunch badge/banner do not remain stale', async () => {
  const oldWindow = globalThis.window
  const redirects = []
  globalThis.window = { location: { assign: path => redirects.push(path) } }
  const app = await readyMachine(basicClient())
  setRegionalRuntime({ prefix: '/mx', basename: '', site: mx, admin: true })
  try {
    await button(article(app.render(), 'MX'), 'Ver checklist').props.onClick()
    button(article(app.render(), 'MX'), 'Ativar país').props.onClick({ currentTarget: { focus() {} } })
    await button(app.render(), 'Confirmar ativação').props.onClick()
    assert.deepEqual(redirects, ['/admin/paises'])
  } finally { app.close(); globalThis.window = oldWindow }
})

test('Unmount aborts country API requests and ignores late responses', async () => {
  let options
  let resolveChecklist
  const app = await readyMachine(basicClient({ readiness: (code, args) => { options = args; return new Promise(resolve => { resolveChecklist = resolve }) } }))
  const pending = button(article(app.render(), 'MX'), 'Ver checklist').props.onClick()
  app.close()
  assert.equal(options.signal.aborted, true)
  resolveChecklist(readiness())
  await pending
})

function loginEnvironment(response) {
  const previous = { fetch: globalThis.fetch, window: globalThis.window, localStorage: globalThis.localStorage, location: globalThis.location }
  const calls = []
  const redirects = []
  const state = new Map()
  globalThis.location = { origin: 'https://jobs.portalerp.com', pathname: '/admin/login' }
  globalThis.window = { location: { assign: url => redirects.push(url) } }
  globalThis.localStorage = { getItem: key => state.get(key) || null, setItem: (key, value) => state.set(key, String(value)), removeItem: key => state.delete(key) }
  globalThis.fetch = async (...args) => { calls.push(args); return response }
  setRegionalRuntime({ prefix: '/br', basename: '', site: br, admin: true })
  return { calls, redirects, state, close() { Object.assign(globalThis, previous) } }
}
test('Actual login selects Mexico endpoint without re-prefixing, stores response site and fully reloads root Admin', async () => {
  const env = loginEnvironment(new Response(JSON.stringify({ user_type: 'admin', user_id: 2, email: 'synthetic@example.test', site_code: 'MX', access_token: 'synthetic.mx.token', refresh_token: 'synthetic-refresh' }), { status: 200 }))
  const app = machine(LoginPage)
  try {
    find(app.render(), node => node.type === 'select').props.onChange({ target: { value: 'MX' } })
    await find(app.render(), node => node.type === 'form').props.onSubmit({ preventDefault() {} })
    assert.equal(env.calls[0][0], '/mx/api/auth/login/admin')
    assert.equal(env.calls[0][1].method, 'POST')
    assert.deepEqual(env.redirects, ['/admin'])
    assert.equal(env.state.get('authToken'), 'synthetic.mx.token')
    assert.equal(JSON.parse(env.state.get('adminData')).site_code, 'MX')
    assert.equal(app.loginCalls[0][1], 'admin')
  } finally { app.close(); env.close() }
})

test('Failed selected-country login shows country name and backend message without clearing an existing session', async () => {
  const env = loginEnvironment(new Response(JSON.stringify({ error: 'Sem acesso a este país.' }), { status: 401 }))
  env.state.set('userType', 'admin')
  env.state.set('authToken', 'existing-session')
  const app = machine(LoginPage)
  try {
    find(app.render(), node => node.type === 'select').props.onChange({ target: { value: 'US' } })
    await find(app.render(), node => node.type === 'form').props.onSubmit({ preventDefault() {} })
    assert.equal(env.calls[0][0], '/us/api/auth/login/admin')
    assert.match(renderToStaticMarkup(app.render()), /Estados Unidos: Sem acesso a este país\./)
    assert.equal(env.state.get('authToken'), 'existing-session')
    assert.deepEqual(env.redirects, [])
  } finally { app.close(); env.close() }
})

test('Prefixed Mexico login starts with Mexico selected, root Admin still starts with Brazil', () => {
  const env = loginEnvironment(new Response('{}', { status: 200 }))
  try {
    for (const [basename, expected] of [['/mx', 'MX'], ['', 'BR']]) {
      setRegionalRuntime({ prefix: '/mx', basename, site: mx, admin: true })
      const app = machine(LoginPage)
      try {
        assert.equal(find(app.render(), node => node.type === 'select').props.value, expected)
      } finally { app.close() }
    }
  } finally { env.close() }
})
