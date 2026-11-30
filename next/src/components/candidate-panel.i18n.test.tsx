import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { getT, messagesFor, type MessageKey } from '@/i18n'
import { es } from '@/i18n/messages/es'
import { en } from '@/i18n/messages/en'
import { ptPT } from '@/i18n/messages/pt-PT'
import { resumePath } from '@/lib/route-i18n'

// Keep the real context/provider and server renderer; only state/effects are controlled
// so every dashboard tab and asynchronous notification can be inspected without a DOM.
const state = vi.hoisted(() => ({ index: 0, cells: [] as unknown[], effects: [] as (() => void)[] }))
const calls = vi.hoisted(() => ({ fetch: vi.fn(), jobs: vi.fn(), clear: vi.fn(), replace: vi.fn(), refresh: vi.fn(), site: vi.fn(), cookies: vi.fn(), redirect: vi.fn() }))
vi.mock('react', async () => ({
  ...(await vi.importActual<typeof import('react')>('react')),
  useState: (initial: unknown) => {
    const index = state.index++
    if (!(index in state.cells)) state.cells[index] = typeof initial === 'function' ? initial() : initial
    return [state.cells[index], (next: unknown) => { state.cells[index] = typeof next === 'function' ? next(state.cells[index]) : next }]
  },
  useEffect: (effect: () => void) => { state.effects.push(effect) },
}))
vi.mock('@/components/RegionalLink', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))
vi.mock('@/lib/public-job-url', () => ({ publicJobRelativePath: (job: { id: number }, locale: string) => `/${locale}/jobs/${job.id}` }))
vi.mock('@/lib/regional-routes', () => ({ browserRegionalPath: (path: string) => path }))
vi.mock('@/lib/regional-navigation', () => ({ useRouter: () => ({ replace: calls.replace, refresh: calls.refresh }) }))
vi.mock('@/lib/candidate-client', () => ({ authPath: (path: string) => `/auth/${path}`, candidatePath: (path: string) => `/candidate/${path}`, candidateFetch: calls.fetch, clearLegacyCandidateSession: calls.clear }))
vi.mock('@/lib/candidate-bff', () => ({ ACCESS_COOKIE: 'access', REFRESH_COOKIE: 'refresh' }))
vi.mock('@/lib/site-resolver.server', () => ({ getSiteContext: calls.site }))
vi.mock('next/headers', () => ({ cookies: calls.cookies }))
vi.mock('@/lib/regional-redirect.server', () => ({ regionalRedirect: calls.redirect }))

import { I18nProvider } from '@/i18n/client'
import { CandidateDashboard } from '@/components/candidate/CandidateDashboard'
import CandidateDashboardPage, { generateMetadata } from '@/app/(regional)/[country]/candidato/dashboard/page'

const sites = [
  { country_code: 'BR', locale: 'pt-BR' },
  { country_code: 'MX', locale: 'es-MX' },
  { country_code: 'US', locale: 'en-US' },
  { country_code: 'PT', locale: 'pt-PT' },
  { country_code: 'CO', locale: 'es-CO' },
]
const source = readFileSync(new URL('./candidate/CandidateDashboard.tsx', import.meta.url), 'utf8')
const panelKeys = [...new Set([...source.matchAll(/t\('(cand\.[^']+)'/g)].map(match => match[1]))] as MessageKey[]
const catalogs = { MX: es, US: en, PT: ptPT, CO: messagesFor({ country_code: 'CO', locale: 'es-CO' }) }
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const pt = getT(sites[0])
const job = { id: 10, title: 'Engineer', is_company_hidden: true }
const statuses = ['applied', 'reviewing', 'interview', 'accepted', 'rejected', 'withdrawn']
const applications = statuses.map((status, index) => ({ id: index + 1, job_id: 10 + index, status, applied_at: '2026-11-28T12:00:00Z', job: index === 0 ? job : undefined }))
const profile = { id: 1, first_name: 'Alex', last_name: 'Test', full_name: 'Alex Test', email: 'alex@example.invalid', site_membership: { is_discoverable: false } }
const resume = { experiences: [{}], educations: [{}], skills: [{}], certifications: [{}], projects: [{}], languages: [{}] }
type Node = { type: unknown; props: Record<string, any> }
function nodes(tree: unknown): Node[] {
  if (!tree || typeof tree !== 'object') return []
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  const node = tree as Node
  return node.props ? [node, ...nodes(node.props.children)] : []
}
function nodeText(tree: unknown): string {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree)
  if (Array.isArray(tree)) return tree.map(nodeText).join('')
  return tree && typeof tree === 'object' && 'props' in tree ? nodeText((tree as Node).props.children) : ''
}
function seed(tab = 'jobs', extra: Record<number, unknown> = {}) {
  state.cells = [false, tab, { email: 'alex@example.invalid', site_code: 'TEST' }, profile, resume, [job, { id: 99, title: 'Analyst' }], applications, '', '', '', false, null, '', '']
  for (const [index, value] of Object.entries(extra)) state.cells[Number(index)] = value
}
function render(site = sites[0]) {
  state.index = 0
  let tree!: React.ReactElement
  function Probe() { tree = CandidateDashboard({ locale: 'pt-BR' }); return tree }
  const html = renderToStaticMarkup(<I18nProvider messages={messagesFor(site)} country={site.country_code} locale={site.locale}><Probe /></I18nProvider>)
  return { html, tree }
}
function button(tree: React.ReactElement, label: string) {
  const node = nodes(tree).find(node => node.type === 'button' && nodeText(node.props.children).trim() === label)
  if (!node) throw new Error(`Button not found: ${label}`)
  return node
}
function assertTranslated(html: string, site: typeof sites[number], keys: MessageKey[], vars: Record<string, string | number> = {}) {
  const t = getT(site)
  for (const key of keys) {
    expect(html, key).toContain(escape(t(key, vars)))
    if (site.country_code !== 'BR' && t(key, vars) !== pt(key, vars)) expect(html, `Brazilian text leaked for ${key}`).not.toContain(escape(pt(key, vars)))
  }
}
beforeEach(() => {
  Object.values(calls).forEach(mock => mock.mockReset())
  state.index = 0; state.cells = []; state.effects = []
  vi.stubGlobal('React', React)
  vi.stubGlobal('fetch', calls.jobs)
  vi.stubGlobal('window', { location: { pathname: '/test/candidato/dashboard', search: '' }, setTimeout: vi.fn(), history: { replaceState: vi.fn() } })
  calls.fetch.mockImplementation(async (path: string) => {
    if (path === '/auth/me') return { email: 'alex@example.invalid', site_code: 'TEST' }
    if (path === '/candidate/profile') return profile
    if (path.startsWith('/candidate/applications?')) return { applications }
    if (path === '/candidate/resume') return resume
    return {}
  })
  calls.jobs.mockResolvedValue({ ok: true, json: async () => ({ jobs: [job] }) })
})
afterEach(() => vi.unstubAllGlobals())

describe.each(sites)('candidate panel in %o', site => {
  const t = getT(site)
  it('uses the localized loading state', () => {
    seed('jobs', { 10: true })
    assertTranslated(render(site).html, site, ['cand.loading'])
  })
  it('translates navigation, job cards, search placeholder and application buttons', () => {
    seed('jobs', { 3: null, 2: null })
    const { html } = render(site)
    assertTranslated(html, site, ['cand.area', 'cand.logout', 'cand.tab.jobs', 'cand.tab.applications', 'cand.tab.resume', 'cand.tab.profile', 'cand.jobs.title', 'cand.jobs.searchPlaceholder', 'cand.jobs.found', 'cand.company.confidential', 'cand.company.fallback', 'cand.jobs.locationFallback', 'cand.jobs.details', 'cand.jobs.applied', 'cand.jobs.apply'], { count: 2 })
    seed('jobs', { 11: 99 })
    assertTranslated(render(site).html, site, ['cand.jobs.sending'])
  })
  it('translates all application statuses and fallback titles and formats dates with provider locale', () => {
    seed('applications')
    const { html } = render(site)
    assertTranslated(html, site, ['cand.applications.title', 'cand.applications.allStatuses', 'cand.applications.withdraw', ...statuses.map(status => `cand.status.${status}` as MessageKey)])
    expect(html).toContain(escape(t('cand.applications.jobFallback', { id: 11 })))
    expect(html).toContain(new Date('2026-11-28T12:00:00Z').toLocaleDateString(site.locale))
    // The legacy prop is deliberately pt-BR: links and dates must use the provider.
    expect(html).toContain(`/${site.locale}/jobs/10`)
    seed('applications', { 6: [] })
    assertTranslated(render(site).html, site, ['cand.applications.empty'])
  })
  it('translates resume sections and both privacy states', () => {
    seed('resume')
    assertTranslated(render(site).html, site, ['cand.resume.title', 'cand.resume.items', 'cand.resume.experiences', 'cand.resume.educations', 'cand.resume.skills', 'cand.resume.certifications', 'cand.resume.projects', 'cand.resume.languages', 'cand.resume.edit', 'cand.privacy.title', 'cand.privacy.description', 'cand.privacy.private'], { count: 6 })
    expect(render(site).html).toContain(`href="${resumePath(site.country_code)}"`)
    seed('resume', { 3: { ...profile, site_membership: { is_discoverable: true } } })
    assertTranslated(render(site).html, site, ['cand.privacy.visible'])
  })
  it('translates profile labels and saving state', () => {
    seed('profile')
    assertTranslated(render(site).html, site, ['cand.profile.title', 'cand.profile.description', 'cand.profile.name', 'cand.profile.email', 'cand.profile.phone', 'cand.profile.save'])
    seed('profile', { 11: 'profile' })
    assertTranslated(render(site).html, site, ['cand.profile.saving'])
  })
  it('preserves localized regional consent and its controls', () => {
    seed('jobs', { 0: true })
    assertTranslated(render(site).html, site, ['consent.title', 'consent.body', 'consent.allow', 'consent.keep'])
  })
  it('localizes apply, withdrawal, profile and privacy success notifications', async () => {
    for (const [tab, label, expected, extra] of [
      ['jobs', 'cand.jobs.apply', 'cand.application.sent', {}],
      ['applications', 'cand.applications.withdraw', 'cand.application.withdrawn', {}],
      ['resume', 'cand.privacy.private', 'cand.privacy.visibleNotice', {}],
      ['resume', 'cand.privacy.visible', 'cand.privacy.privateNotice', { 3: { ...profile, site_membership: { is_discoverable: true } } }],
    ] as Array<[string, MessageKey, MessageKey, Record<number, unknown>]>) {
      seed(tab, extra)
      const { tree } = render(site)
      await button(tree, t(label)).props.onClick()
      assertTranslated(render(site).html, site, [expected])
    }
    seed('profile')
    const form = nodes(render(site).tree).find(node => node.type === 'form')!
    await form.props.onSubmit({ preventDefault: vi.fn() })
    assertTranslated(render(site).html, site, ['cand.profile.updated'])
  })
  it('localizes all mutation fallback errors', async () => {
    for (const [tab, label, expected] of [
      ['jobs', 'cand.jobs.apply', 'cand.error.apply'],
      ['applications', 'cand.applications.withdraw', 'cand.error.withdraw'],
      ['resume', 'cand.privacy.private', 'cand.error.updatePrivacy'],
    ] as Array<[string, MessageKey, MessageKey]>) {
      seed(tab)
      const { tree } = render(site)
      calls.fetch.mockRejectedValueOnce(null)
      await button(tree, t(label)).props.onClick()
      assertTranslated(render(site).html, site, [expected])
    }
    seed('profile')
    calls.fetch.mockRejectedValueOnce(null)
    await nodes(render(site).tree).find(node => node.type === 'form')!.props.onSubmit({ preventDefault: vi.fn() })
    assertTranslated(render(site).html, site, ['cand.error.updateProfile'])
  })
  it('localizes loading errors', async () => {
    for (const key of ['cand.error.loadJobs', 'cand.error.loadPanel'] as MessageKey[]) {
      seed()
      state.effects = []
      if (key === 'cand.error.loadJobs') calls.jobs.mockResolvedValueOnce({ ok: false })
      else calls.fetch.mockRejectedValueOnce({ status: 500 })
      render(site)
      state.effects[0]()
      for (let index = 0; index < 20; index++) await Promise.resolve()
      assertTranslated(render(site).html, site, [key])
    }
  })
  it('localizes metadata by regional params while retaining noindex', async () => {
    calls.site.mockResolvedValue({ site, locale: site.locale })
    const metadata = await generateMetadata({ params: Promise.resolve({ country: site.country_code.toLowerCase() }) })
    expect(metadata).toEqual({ title: t('meta.cand.dashboard'), robots: { index: false, follow: false } })
    expect(calls.site).toHaveBeenCalledWith(site.country_code.toLowerCase())
  })
})

describe('Brazil remains unchanged', () => {
  it('preserves byte-identical HTML of all four tabs captured from the original HEAD component', () => {
    const baseline = {
      jobs: '6da71277b9c41514d1b83b0cfbbc8aa95431461c4fe0ed603c9a1f112aef136a',
      applications: '7280204d19182d4164e1ec6fdc9ea35ea775d1ca69d32b1cfda8afe5f8b9236a',
      resume: '46f21d3d2c1a3f848fafec148cef7b7699d722de8d4c1617481d01e9c3f92a81',
      profile: '02f3c372b9deac7e93a2059ae8348eab5e96f1ee69e54b2b0cef5f9be3e79559',
    }
    for (const [tab, hash] of Object.entries(baseline)) {
      seed(tab)
      expect(createHash('sha256').update(render().html).digest('hex'), tab).toBe(hash)
    }
  })
  it('preserves original Brazilian headings, messages, statuses and interpolations', () => {
    const text = ['Buscar vagas', 'Candidaturas', 'Currículo', 'Perfil', 'Vagas disponíveis', 'Buscar cargo, empresa ou cidade', '2 vagas encontradas', 'Empresa Confidencial', 'Local a definir', 'Detalhes', 'Candidatado', 'Candidatar-se']
    seed()
    for (const original of text) expect(render().html).toContain(original)
    seed('applications')
    for (const original of ['Minhas candidaturas', 'Todos os status', 'Enviada', 'Em análise', 'Entrevista', 'Aceita', 'Não selecionada', 'Retirada', 'Vaga #11', 'Retirar']) expect(render().html).toContain(original)
    seed('resume')
    for (const original of ['Meu currículo', '6 itens cadastrados no perfil profissional.', 'Experiências', 'Formações', 'Tecnologias', 'Certificações', 'Projetos', 'Idiomas', 'Editar currículo completo', 'Privacidade regional', 'Currículo privado']) expect(render().html).toContain(original)
    seed('profile')
    for (const original of ['Meu perfil', 'Dados da identidade profissional global.', 'Nome', 'Email', 'Telefone', 'Salvar perfil']) expect(render().html).toContain(original)
    expect(pt('meta.cand.dashboard')).toBe('Painel do candidato')
  })
})

describe('complete non-Brazilian catalogs (no silent pt-BR fallback)', () => {
  it.each(sites.slice(1))('$locale defines every panel and metadata key explicitly', site => {
    const catalog = catalogs[site.country_code as keyof typeof catalogs]
    const missing = [...panelKeys, 'meta.cand.dashboard'].filter(key => !Object.hasOwn(catalog, key))
    expect(missing).toEqual([])
  })
})

describe('candidate dashboard page guards', () => {
  it('keeps authenticated access and passes the site locale', async () => {
    calls.site.mockResolvedValue({ locale: 'en-US' })
    calls.cookies.mockResolvedValue({ has: (name: string) => name === 'access' })
    const page = await CandidateDashboardPage()
    expect(page.type).toBe(CandidateDashboard)
    expect(page.props.locale).toBe('en-US')
    expect(calls.redirect).not.toHaveBeenCalled()
  })
  it('keeps the login redirect for visitors without cookies', async () => {
    calls.site.mockResolvedValue({ locale: 'pt-BR' })
    calls.cookies.mockResolvedValue({ has: () => false })
    await CandidateDashboardPage()
    expect(calls.redirect).toHaveBeenCalledWith('/candidato/login')
  })
})
