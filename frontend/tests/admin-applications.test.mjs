// Offline contract/component checks. Actual JSX is transformed with existing Vite.
// Synthetic hooks and Dialog primitives do not claim browser/DOM keyboard QA.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { transformWithEsbuild } from 'vite'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { setRegionalRuntime } from '../src/lib/regional-runtime.js'

const require = createRequire(import.meta.url)
const key = '__adminApplicationsOfflineHarness'
const locales = Object.fromEntries(await Promise.all(['pt-BR', 'en-US', 'es-ES'].map(async locale => [locale, JSON.parse(await readFile(new URL(`../src/locales/${locale}.json`, import.meta.url), 'utf8'))])))
const source = await readFile(new URL('../src/pages/admin/AdminApplicationsContent.jsx', import.meta.url), 'utf8')
const sidebarSource = await readFile(new URL('../src/components/admin/AdminSidebar.jsx', import.meta.url), 'utf8')
const dialog = {
  Root: ({ open, children }) => open ? children : null,
  Portal: ({ children }) => React.createElement('div', null, children),
  Overlay: () => null,
  Content: ({ children }) => React.createElement('div', { role: 'dialog' }, children),
  Title: ({ children }) => React.createElement('h2', null, children),
  Description: ({ children }) => React.createElement('p', null, children),
  Close: ({ children, asChild, ...props }) => asChild ? children : React.createElement('button', props, children),
}
async function loadComponent(input, filename, extras = '') {
  const transformed = await transformWithEsbuild(input + extras, filename, { loader: 'jsx', jsx: 'automatic' })
  let code = transformed.code.replace(/import \{[^}]+\} from "react";/, `const useState=(...a)=>globalThis.${key}.useState(...a); const useRef=(...a)=>globalThis.${key}.useRef(...a); const useEffect=(...a)=>globalThis.${key}.useEffect(...a);`)
  code = code.replace(/import \{ useTranslation \} from "react-i18next";/, `const useTranslation=()=>({t:(...a)=>globalThis.${key}.t(...a)});`)
  code = code.replace(/import \* as Dialog from "@radix-ui\/react-dialog";/, `const Dialog=${Object.keys(dialog).map(name => `${name}: (...a)=>globalThis.${key}.dialog.${name}(...a)`).reduce((all, entry) => `${all}${entry},`, '{')} };`)
  code = code.replace(/import \{ Link, useLocation \} from "react-router-dom";/, `const Link=({children,to,...props})=>globalThis.${key}.link(children,to,props); const useLocation=()=>({pathname:'/admin/candidaturas'});`)
  code = code.replace(/import \{[^}]+\} from "@\/lib\/import-preview-client.js";/, `const canAdminPreview=()=>false; const createImportPreviewClient=()=>({capabilities:async()=>({})});`)
  for (const name of ['react/jsx-runtime', 'lucide-react']) code = code.replaceAll(JSON.stringify(name), JSON.stringify(pathToFileURL(require.resolve(name)).href))
  code = code.replaceAll('"@/lib/regional-runtime.js"', JSON.stringify(new URL('../src/lib/regional-runtime.js', import.meta.url).href))
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}
const { default: Page, ApplicationDetail, formatDate, errorKey, listUrl } = await loadComponent(source, 'AdminApplicationsContent.jsx', '\nexport { ApplicationDetail, formatDate, errorKey, listUrl }\n')
const { default: Sidebar } = await loadComponent(sidebarSource, 'AdminSidebar.jsx')
const site = { code: 'BR', locale: 'pt-BR', timezone: 'America/Sao_Paulo' }
const item = { id: 7, status: 'accepted', applied_at: '2026-11-25T01:30:00Z', candidate: { id: 2, name: '<script>Ana</script>' }, job: { id: 3, title: 'Analista' }, company: { id: 4, name: 'Empresa sintética' } }
const list = (overrides = {}) => ({ items: [item], total: 53, page: 1, pages: 3, per_page: 25, status_counts: { applied: 5, reviewing: 10, interview: 7, accepted: 21, rejected: 9, withdrawn: 1 }, site, ...overrides })
const detail = (overrides = {}) => ({ ...item, updated_at: '2026-11-25T03:00:00Z', history: [{ id: 11, from_status: 'applied', to_status: 'accepted', actor_role: 'company', changed_at: '2026-11-25T03:00:00Z' }], ...overrides })
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data })
const settle = async () => { await new Promise(resolve => setImmediate(resolve)) }
function machine(Component = Page, transport = url => response(url.includes('access-capabilities') ? { can_view_applications: true } : list()), props = {}, locale = 'pt-BR') {
  const slots = []
  let cursor = 0
  const pendingEffects = []
  const calls = []
  const previous = { fetch: globalThis.fetch, localStorage: globalThis.localStorage, state: globalThis[key] }
  const storage = { getItem: name => ({ authToken: 'synthetic-test-token', userType: 'admin' })[name] || null, removeItem() {} }
  globalThis.localStorage = storage
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return transport(url, options, calls.length) }
  setRegionalRuntime({ prefix: '/br', basename: '/br', site, admin: true })
  globalThis[key] = {
    dialog,
    link: (children, to, props) => React.createElement('a', { href: to, ...props }, children),
    t(path, values = {}) {
      const value = path.split('.').reduce((value, segment) => value?.[segment], locales[locale])
      if (typeof value !== 'string') throw new Error(`Missing translation: ${locale}.${path}`)
      return value.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? `{{${name}}}`)
    },
    useState(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }]
    },
    useRef(initial) { const index = cursor++; if (!(index in slots)) slots[index] = { current: initial }; return slots[index] },
    useEffect(fn, deps) {
      const index = cursor++
      const old = slots[index]
      if (!old || deps.some((dep, i) => !Object.is(dep, old.deps[i]))) {
        slots[index] = { deps, cleanup: old?.cleanup }
        pendingEffects.push(() => { slots[index].cleanup?.(); slots[index].cleanup = fn() })
      }
    },
  }
  // Synthetic nested stateless components use the same hook namespace.
  return {
    calls,
    render() { cursor = 0; return Component(props) },
    effects() { pendingEffects.splice(0).forEach(run => run()) },
    async tick() { const tree = this.render(); this.effects(); await settle(); return tree },
    async ready() { await this.tick(); await this.tick(); return this.render() },
    close() { slots.filter(value => value?.cleanup).forEach(value => value.cleanup()); globalThis.fetch = previous.fetch; globalThis.localStorage = previous.localStorage; globalThis[key] = previous.state },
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
const find = (tree, match) => nodes(tree).find(match)
const byId = (tree, id) => find(tree, node => node.props?.id === id)
const button = (tree, label) => find(tree, node => node.type === 'button' && text(node).includes(label))
const html = app => renderToStaticMarkup(app.render())

// Tests are deliberately sequential: the synthetic hooks/fetch are scoped globals.
test('capability check precedes list; true is required and all calls are regional GET', async () => {
  for (const allowed of [false, undefined, 'true', true]) {
    const app = machine(Page, url => response(url.includes('access-capabilities') ? { can_view_applications: allowed } : list()))
    try {
      assert.match(html(app), /Carregando/)
      app.effects(); await settle()
      assert.equal(app.calls.length, 1)
      await app.tick()
      assert.equal(app.calls.length, allowed === true ? 2 : 1)
      if (allowed !== true) assert.match(html(app), /não tem permissão/)
      for (const call of app.calls) { assert.match(call.url, /^\/br\/api\/admin\//); assert.equal(call.options.method, 'GET'); assert.equal(call.options.body, undefined); assert.equal(call.options.cache, 'no-store'); assert.ok(call.options.signal instanceof AbortSignal) }
    } finally { app.close() }
  }
})

test('backend status counts, UTC dates, responsive list and escaped markup are rendered without sensitive data', async () => {
  const app = machine()
  try {
    await app.ready()
    const markup = html(app)
    assert.match(markup, /Total: 53 candidaturas/)
    assert.match(markup, /America\/Sao_Paulo/)
    assert.match(markup, /24\/11\/2026, 22:30/)
    assert.match(markup, /Aprovada/)
    assert.match(markup, /&lt;script&gt;Ana&lt;\/script&gt;/)
    assert.doesNotMatch(markup, /<script>Ana|Contratad|mailto:|download=/)
    assert.match(markup, /lg:hidden/)
    assert.match(markup, /lg:block/)
    const tree = app.render()
    const summary = find(tree, node => node.type === 'dl' && node.props.className.includes('grid-cols-2'))
    assert.deepEqual(nodes(summary).filter(node => node.type === 'dd').map(text), ['5', '10', '7', '21', '9', '1'])
    assert.equal(button(tree, 'Anterior').props.disabled, true)
    assert.equal(button(tree, 'Próxima').props.disabled, false)
  } finally { app.close() }
})

test('draft search/status/dates dispatch only on submit; paging, per_page and clear reset to page one', async () => {
  const app = machine(Page, url => {
    if (url.includes('access-capabilities')) return response({ can_view_applications: true })
    const params = new URL(url, 'http://synthetic.invalid').searchParams
    return response(list({ page: Number(params.get('page')), per_page: Number(params.get('per_page')) }))
  })
  try {
    await app.ready()
    let tree = app.render()
    button(tree, 'Próxima').props.onClick(); await app.tick()
    assert.equal(new URL(app.calls.at(-1).url, 'http://synthetic.invalid').searchParams.get('page'), '2')
    const baseline = app.calls.length
    for (const [id, value] of [['applications-search', '  Ana & ERP  '], ['applications-status', 'accepted'], ['applications-date_from', '2026-11-01'], ['applications-date_to', '2026-11-25']]) {
      byId(app.render(), id).props.onChange({ target: { value } }); await app.tick()
      assert.equal(app.calls.length, baseline)
    }
    find(app.render(), node => node.type === 'form').props.onSubmit({ preventDefault() {} }); await app.tick()
    let params = new URL(app.calls.at(-1).url, 'http://synthetic.invalid').searchParams
    assert.deepEqual(Object.fromEntries(params), { page: '1', per_page: '25', q: 'Ana & ERP', status: 'accepted', date_from: '2026-11-01', date_to: '2026-11-25' })
    byId(app.render(), 'applications-per-page').props.onChange({ target: { value: '50' } }); await app.tick()
    params = new URL(app.calls.at(-1).url, 'http://synthetic.invalid').searchParams
    assert.equal(params.get('per_page'), '50'); assert.equal(params.get('page'), '1')
    button(app.render(), 'Próxima').props.onClick(); await app.tick()
    button(app.render(), 'Limpar filtros').props.onClick(); await app.tick()
    params = new URL(app.calls.at(-1).url, 'http://synthetic.invalid').searchParams
    assert.equal(params.get('page'), '1'); assert.equal(params.get('q'), ''); assert.equal(params.has('status'), false)
    assert.equal(params.has('date_from'), false); assert.equal(params.has('date_to'), false)
    assert.equal(byId(app.render(), 'applications-date_from').props.value, '')
  } finally { app.close() }
})

test('inverted dates are localized and dispatch no list request', async () => {
  const app = machine()
  try {
    await app.ready()
    const count = app.calls.length
    byId(app.render(), 'applications-date_from').props.onChange({ target: { value: '2026-12-01' } })
    byId(app.render(), 'applications-date_to').props.onChange({ target: { value: '2026-11-01' } })
    find(app.render(), node => node.type === 'form').props.onSubmit({ preventDefault() {} }); await app.tick()
    assert.equal(app.calls.length, count)
    assert.match(html(app), /data inicial anterior ou igual/)
    assert.equal(byId(app.render(), 'applications-date_from').props['aria-invalid'], true)
  } finally { app.close() }
})

test('list abort/race guard rejects stale JSON bodies and unmount aborts outstanding reads', async () => {
  const pending = []
  const app = machine(Page, url => url.includes('access-capabilities') ? response({ can_view_applications: true }) : new Promise(resolve => pending.push(resolve)))
  try {
    await app.ready()
    const first = app.calls.at(-1)
    byId(app.render(), 'applications-search').props.onChange({ target: { value: 'fresh' } })
    find(app.render(), node => node.type === 'form').props.onSubmit({ preventDefault() {} }); await app.tick()
    assert.equal(first.options.signal.aborted, true)
    pending[1](response(list({ items: [{ ...item, candidate: { name: 'Fresh name' } }] }))); await settle()
    pending[0](response(list({ items: [{ ...item, candidate: { name: 'Stale name' } }] }))); await settle()
    assert.match(html(app), /Fresh name/); assert.doesNotMatch(html(app), /Stale name/)
    button(app.render(), 'Próxima').props.onClick(); await app.tick()
    const last = app.calls.at(-1)
    app.close()
    assert.equal(last.options.signal.aborted, true)
    pending[2](response(list({ page: 2 }))); await settle()
  } catch (err) { app.close(); throw err }
})

test('capability unmount aborts request and late resolution never fetches list', async () => {
  let resolve
  const app = machine(Page, () => new Promise(done => { resolve = done }))
  app.render(); app.effects(); await settle()
  const call = app.calls[0]
  app.close(); resolve(response({ can_view_applications: true })); await settle()
  assert.equal(call.options.signal.aborted, true); assert.equal(app.calls.length, 1)
})

test('errors are localized by code/status, never expose raw backend errors, and permit retries', async () => {
  for (const [status, code, expected] of [[403, 'forbidden', /não tem permissão/], [400, 'invalid_date_range', /datas válidas/], [404, 'application_not_found', /não foi encontrada/], [429, null, /Muitas consultas/], [503, null, /temporariamente indisponível/]]) {
    let failed = true
    const app = machine(Page, url => response(url.includes('access-capabilities') ? { can_view_applications: true } : failed ? { code, error: 'RAW_SECRET_BACKEND' } : list(), url.includes('access-capabilities') ? 200 : failed ? status : 200))
    try {
      await app.ready()
      assert.match(html(app), expected); assert.doesNotMatch(html(app), /RAW_SECRET_BACKEND/)
      failed = false; find(app.render(), node => typeof node.props?.onRetry === 'function').props.onRetry(); await app.tick()
      assert.match(html(app), /Total: 53/)
    } finally { app.close() }
  }
  const app = machine(Page, () => { throw new TypeError('SYNTHETIC_NETWORK_SECRET') })
  try { await app.ready(); assert.match(html(app), /Não foi possível carregar/); assert.doesNotMatch(html(app), /SYNTHETIC_NETWORK_SECRET/); assert.equal(app.calls.length, 1) } finally { app.close() }
})

test('empty result and malformed site response do not display stale data', async () => {
  for (const [result, expected] of [[list({ items: [], total: 0, pages: 0, status_counts: {} }), /Nenhuma candidatura encontrada/], [list({ site: { ...site, timezone: 'invalid' } }), /não pôde ser validada/]]) {
    const app = machine(Page, url => response(url.includes('access-capabilities') ? { can_view_applications: true } : result))
    try { await app.ready(); assert.match(html(app), expected) } finally { app.close() }
  }
})

test('detail opens controlled modal and return-focus callback restores trigger or heading', async () => {
  const app = machine()
  try {
    await app.ready()
    let focused = 0
    const trigger = { isConnected: true, focus() { focused++ } }
    const tree = app.render()
    const detailButton = find(tree, node => node.type === 'button' && node.props['aria-label']?.startsWith('Ver detalhes'))
    detailButton.props.onClick({ currentTarget: trigger })
    const openTree = app.render()
    const root = find(openTree, node => node.type === dialog.Root || node.props?.onOpenChange)
    assert.equal(root.props.open, true)
    const content = find(openTree, node => node.props?.onCloseAutoFocus)
    let prevented = false
    content.props.onCloseAutoFocus({ preventDefault() { prevented = true } })
    assert.equal(prevented, true); assert.equal(focused, 1)
    trigger.isConnected = false
    const headingRef = byId(openTree, 'admin-applications-heading').ref
    headingRef.current = { focus() { focused += 10 } }
    content.props.onCloseAutoFocus({ preventDefault() {} })
    assert.equal(focused, 11)
    root.props.onOpenChange(false)
    const closedRoot = find(app.render(), node => node.props?.onOpenChange)
    assert.equal(closedRoot.props.open, false)
    // Native Escape/focus trapping is provided by installed Radix, not emulated here.
    assert.match(source, /@radix-ui\/react-dialog/)
    assert.doesNotMatch(source, /onEscapeKeyDown|disableOutsidePointerEvents=/)
    assert.equal(app.calls.length, 2)
  } finally { app.close() }
})

test('detail contract shows updated date, transition and role with no contact/resume fields', async () => {
  const app = machine(ApplicationDetail, () => response({ ...detail(), email: 'DO_NOT_SHOW@example.test', resume_url: 'DO_NOT_SHOW_resume' }), { id: 7, site })
  try {
    await app.ready()
    const markup = html(app)
    assert.match(app.calls[0].url, /\/br\/api\/admin\/applications\/7$/)
    assert.match(markup, /Histórico de situação/); assert.match(markup, /Aprovada/); assert.match(markup, /Perfil responsável.*Empresa/)
    assert.match(markup, /25\/11\/2026, 00:00/); assert.match(markup, /Última atualização/)
    assert.doesNotMatch(markup, /DO_NOT_SHOW|mailto:|download=/)
  } finally { app.close() }
})

test('detail rejects mismatched ID and aborts late responses on modal unmount', async () => {
  const invalid = machine(ApplicationDetail, () => response(detail({ id: 99 })), { id: 7, site })
  try { await invalid.ready(); assert.match(html(invalid), /não pôde ser validada/) } finally { invalid.close() }
  let resolve
  const app = machine(ApplicationDetail, () => new Promise(done => { resolve = done }), { id: 7, site })
  app.render(); app.effects(); await settle()
  const call = app.calls[0]
  app.close(); resolve(response(detail())); await settle()
  assert.equal(call.options.signal.aborted, true)
})

test('sidebar exposes translated Applications only on strict API capability true, independent of emails', async () => {
  for (const allowed of [false, undefined, 'true', true]) {
    const app = machine(Sidebar, () => response({ can_view_applications: allowed, can_manage_emails: false }), {}, 'en-US')
    try {
      assert.doesNotMatch(html(app), /href="\/admin\/candidaturas"/)
      await app.ready()
      if (allowed === true) assert.match(html(app), /href="\/admin\/candidaturas"[^>]*>.*Applications/)
      else assert.doesNotMatch(html(app), /href="\/admin\/candidaturas"/)
      assert.doesNotMatch(html(app), /href="\/admin\/emails"/)
    } finally { app.close() }
  }
})

test('translations have equal complete namespaces and accepted means approved, never hired', async () => {
  const flatten = (object, prefix = '') => Object.entries(object).flatMap(([name, value]) => typeof value === 'object' ? flatten(value, `${prefix}${name}.`) : [`${prefix}${name}`]).sort()
  const keys = flatten(locales['pt-BR'].adminApplications)
  for (const locale of ['pt-BR', 'en-US', 'es-ES']) {
    assert.deepEqual(flatten(locales[locale].adminApplications), keys)
    const app = machine(Page, url => response(url.includes('access-capabilities') ? { can_view_applications: true } : list({ site: { ...site, locale } })), {}, locale)
    try { await app.ready(); assert.match(html(app), new RegExp(locales[locale].adminApplications.status.accepted)) } finally { app.close() }
  }
  assert.equal(locales['pt-BR'].adminApplications.status.accepted, 'Aprovada')
  assert.equal(locales['en-US'].adminApplications.status.accepted, 'Approved')
  assert.equal(locales['es-ES'].adminApplications.status.accepted, 'Aprobada')
})

test('helper date formatting uses site locale/timezone including day boundaries and invalid dates fail closed', () => {
  for (const regionalSite of [site, { code: 'AU', locale: 'en-US', timezone: 'Australia/Sydney' }, { code: 'AR', locale: 'es-ES', timezone: 'America/Argentina/Buenos_Aires' }]) {
    const expected = new Intl.DateTimeFormat(regionalSite.locale, { timeZone: regionalSite.timezone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.applied_at))
    assert.equal(formatDate(item.applied_at, regionalSite), expected)
  }
  for (const value of [null, '2026-11-25', 'invalidZ', '2026-11-25T00:00:00']) assert.equal(formatDate(value, site), '—')
  assert.equal(formatDate(item.applied_at, { ...site, timezone: 'invalid' }), '—')
  assert.equal(errorKey({ status: 401 }), 'sessionExpired')
  assert.equal(errorKey({ status: 403 }), 'forbidden')
  assert.equal(errorKey({ code: 'invalid_per_page' }), 'invalidFilters')
  assert.equal(errorKey({ code: 'invalid_date_range' }), 'invalidDates')
  assert.match(listUrl({ q: 'a&b', status: 'accepted', date_from: '', date_to: '' }, 2, 100), /page=2&per_page=100&q=a%26b/)
  const emptyParams = new URL(listUrl({ q: '', status: '', date_from: '', date_to: '' }, 1, 25), 'http://local.invalid').searchParams
  assert.deepEqual(Object.fromEntries(emptyParams), { page: '1', per_page: '25', q: '' })
})

test('App route stays inside existing admin protection; no write/export/email dependencies in module', async () => {
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
  assert.match(app, /<ProtectedRoute requiredType="admin">[\s\S]*<Route path="\/admin\/candidaturas" element=\{<AdminApplicationsContent \/>\} \/>/)
  assert.doesNotMatch(source, /method:\s*['"](?:POST|PUT|PATCH|DELETE)|dangerouslySetInnerHTML|\.setItem\(|Blob\(|createObjectURL|download=|emails|outbox|resume_url|email_address/)
  assert.match(sidebarSource, /setApplicationsAllowed\(data\.can_view_applications === true\)/)
})
