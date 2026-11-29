import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const seeded = vi.hoisted(() => ({ states: [] as unknown[] }))
vi.stubGlobal('React', React)
// Seed the fetched client state without introducing a DOM package. Effects never
// run during static rendering; all HTTP helpers are mocked as an extra safeguard.
vi.mock('react', async importOriginal => {
  const actual = await importOriginal<typeof import('react')>()
  return { ...actual, useState: (initial: unknown) => {
    const state = actual.useState(initial)
    return seeded.states.length ? [seeded.states.shift(), state[1]] : state
  } }
})
vi.mock('@/components/RegionalLink', () => ({ default: ({ children, href, ...props }: { children: React.ReactNode; href: string }) => React.createElement('a', { href, ...props }, children) }))
vi.mock('@/lib/regional-navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock('next/navigation', () => ({ usePathname: () => '/br/empresa/dashboard' }))
vi.mock('@/lib/company-client', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/company-client')>(),
  companyAuthPath: (path: string) => `/bff/company/auth/${path}`,
  companyPath: (path: string, query?: URLSearchParams) => `/bff/company/${path}${query ? `?${query}` : ''}`,
  companyFetch: vi.fn().mockResolvedValue({}),
  clearLegacyCompanySession: vi.fn(),
}))

import { I18nProvider } from '@/i18n/client'
import { createT, getT, messagesFor, type MessageKey, type Messages } from '@/i18n'
import { LABELS, NEXT } from '@/lib/company-application-status'
import { statusLabel } from '@/lib/company-client'
import { CompanyShell } from '@/components/company/CompanyShell'
import { CompanyDashboard } from '@/components/company/CompanyDashboard'
import { CompanyJobs } from '@/components/company/CompanyJobs'
import { CompanyCandidates } from '@/components/company/CompanyCandidates'
import { CompanyTalentSearch } from '@/components/company/CompanyTalentSearch'

const sites = [
  { country_code: 'BR', locale: 'pt-BR' },
  { country_code: 'MX', locale: 'es' },
  { country_code: 'US', locale: 'en' },
  { country_code: 'PT', locale: 'pt-PT' },
]
const br = getT(sites[0])
const panelKeys = (Object.keys(messagesFor(sites[0])) as MessageKey[]).filter(key => key.startsWith('panel.'))
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
const session = { company_name: '', site_code: 'BR', site_status: 'approved', permissions: { view_jobs: true, view_candidates: true, manage_users: true } }
const metrics = { company_name: '', site_status: 'approved', total_jobs: 2, active_jobs: 1, max_active_jobs: 5, paused_jobs: 1, total_applications: 7 }
const recentJobs = [{ id: 1, title: 'SAP', is_active: true, applications_count: 7, created_at: '2026-11-28T12:00:00Z' }, { id: 2, title: 'ERP', is_active: false }]
const jobs = { jobs: recentJobs, total: 2, pages: 2, current_page: 1, site_status: 'approved', max_active_jobs: 5 }
const applications = { applications: [{ id: 1, candidate_id: 2, job_id: 3, status: 'applied', applied_at: '2026-11-28T12:00:00Z' }, { id: 2, candidate_id: 4, job_id: 5, status: 'reviewing' }], total: 2, pages: 2, current_page: 1 }
const talentResults = { candidates: [{ id: 10, years_experience: 3 }], total: 1, pages: 2, current_page: 1 }
type Case = { name: string; render: () => React.ReactElement; states?: () => unknown[]; keys: MessageKey[] }
const cases: Case[] = [
  { name: 'shell initial', render: () => <CompanyShell><span>ERP</span></CompanyShell>, keys: ['panel.shell.brand', 'panel.shell.companyArea', 'panel.shell.nav.overview', 'panel.shell.nav.profile', 'panel.shell.openMenu', 'panel.shell.logout'] },
  { name: 'shell authorized navigation', render: () => <CompanyShell><span>ERP</span></CompanyShell>, states: () => [session, true], keys: ['panel.shell.nav.jobs', 'panel.shell.nav.candidates', 'panel.shell.nav.team', 'panel.companyStatus.approved'] },
  { name: 'dashboard loading', render: () => <CompanyDashboard />, keys: ['panel.dashboard.loading'] },
  { name: 'dashboard ready', render: () => <CompanyDashboard />, states: () => [metrics, recentJobs, '', false], keys: ['panel.dashboard.eyebrow', 'panel.dashboard.companyFallback', 'panel.dashboard.description', 'panel.dashboard.publish', 'panel.dashboard.card.totalJobs', 'panel.dashboard.card.activeJobs', 'panel.dashboard.card.pausedJobs', 'panel.dashboard.card.applications', 'panel.dashboard.approvedHint', 'panel.dashboard.recentJobs', 'panel.dashboard.viewsNote', 'panel.dashboard.viewAll', 'panel.dashboard.unknownDate', 'panel.shared.active', 'panel.shared.paused'] },
  { name: 'dashboard pending and empty', render: () => <CompanyDashboard />, states: () => [{ ...metrics, site_status: 'pending' }, [], '', false], keys: ['panel.dashboard.unavailable', 'panel.dashboard.approvalHint', 'panel.dashboard.empty', 'panel.companyStatus.pending'] },
  { name: 'jobs loading', render: () => <CompanyJobs />, keys: ['panel.jobs.eyebrow', 'panel.jobs.title', 'panel.jobs.allStatuses', 'panel.jobs.activeFilter', 'panel.jobs.pausedFilter', 'panel.jobs.searchPlaceholder', 'panel.jobs.loading'] },
  { name: 'jobs ready', render: () => <CompanyJobs />, states: () => [jobs, '', '', 1, null, '', '', true], keys: ['panel.jobs.new', 'panel.jobs.unknownArea', 'panel.jobs.unknownLocation', 'panel.jobs.unknownSalary', 'panel.jobs.edit', 'panel.jobs.pause', 'panel.jobs.activate', 'panel.jobs.delete', 'panel.shared.previous', 'panel.shared.next'] },
  { name: 'jobs read only and empty', render: () => <CompanyJobs />, states: () => [{ ...jobs, jobs: [] }, '', '', 1, null, '', '', false], keys: ['panel.jobs.readOnly', 'panel.jobs.empty'] },
  { name: 'candidates loading', render: () => <CompanyCandidates />, keys: ['panel.candidates.eyebrow', 'panel.candidates.title', 'panel.candidates.description', 'panel.candidates.allJobs', 'panel.candidates.allStatuses', 'panel.candidates.loading', ...Object.values(LABELS)] },
  { name: 'candidates ready', render: () => <CompanyCandidates />, states: () => [applications, [], '', '', 1, null, '', '', true], keys: ['panel.candidates.unknownTitle', 'panel.candidates.unknownLocation', 'panel.candidates.viewProfile', 'panel.candidates.changeStatus', 'panel.shared.previous', 'panel.shared.next'] },
  { name: 'candidates empty', render: () => <CompanyCandidates />, states: () => [{ ...applications, applications: [] }, [], '', '', 1, null, '', '', false], keys: ['panel.candidates.empty'] },
  { name: 'talent search form', render: () => <CompanyTalentSearch />, keys: ['panel.talent.eyebrow', 'panel.talent.title', 'panel.talent.description', 'panel.talent.nameOrTitle', 'panel.talent.namePlaceholder', 'panel.talent.city', 'panel.talent.state', 'panel.talent.statePlaceholder', 'panel.talent.technology', 'panel.talent.allTechnologies', 'panel.talent.minSalary', 'panel.talent.maxSalary', 'panel.talent.salaryPlaceholder', 'panel.talent.minExperience', 'panel.talent.yearsPlaceholder', 'panel.talent.availability', 'panel.talent.anyAvailability', 'panel.talent.immediate', 'panel.talent.negotiable', 'panel.talent.search', 'panel.talent.clear'] },
  { name: 'talent results', render: () => <CompanyTalentSearch />, states: () => [[], '', '', '', '', '', '', '', '', talentResults, false, ''], keys: ['panel.talent.professionalFallback', 'panel.candidates.unknownTitle', 'panel.candidates.unknownLocation', 'panel.talent.profileLink', 'panel.shared.previous', 'panel.shared.next'] },
  { name: 'talent searching and empty', render: () => <CompanyTalentSearch />, states: () => [[], '', '', '', '', '', '', '', '', { ...talentResults, candidates: [] }, true, ''], keys: ['panel.talent.searching', 'panel.talent.empty'] },
]
function renderCase(testCase: Case, site = sites[0], messages: Messages = messagesFor(site)) {
  seeded.states = testCase.states?.() || []
  const html = renderToStaticMarkup(<I18nProvider messages={messages} country={site.country_code} locale={site.locale}>{testCase.render()}</I18nProvider>)
  expect(seeded.states).toEqual([])
  return html
}
afterEach(() => { seeded.states = [] })

describe.each(sites)('company panel with real dictionaries in %o', site => {
  it.each(cases)('$name respects the dictionary and retains Brazil', testCase => {
    const t = getT(site)
    const html = renderCase(testCase, site)
    for (const key of testCase.keys) {
      expect(html, key).toContain(escape(t(key)))
      // Portuguese variants and shared labels can legitimately be identical.
      if (site.country_code !== 'BR' && t(key) !== br(key)) expect(html, key).not.toContain(escape(br(key)))
    }
    expect(html).not.toMatch(/panel\.(?:shell|dashboard|jobs|candidates|talent|shared|applicationStatus|companyStatus)\./)
  })
})

describe.each(sites.slice(1))('complete client wiring in %o', site => {
  // Translations are generated separately by the coordinator. Distinct marker
  // dictionaries make this test fail on hardcoded pt-BR even before that step.
  const translated = { ...messagesFor(site), ...Object.fromEntries(panelKeys.map(key => [key, `[${site.locale}:${key.replaceAll('.', '_')}]${br(key).match(/\{\w+\}/g)?.join('') || ''}`])) } as Messages
  it.each(cases)('$name never leaks any original panel label', testCase => {
    const html = renderCase(testCase, site, translated)
    const t = createT(translated)
    for (const key of testCase.keys) expect(html, key).toContain(escape(t(key)))
    // Match complete text/attribute nodes: short labels such as “Todas” must
    // not falsely match dynamic content or larger labels.
    const nodes = [...html.matchAll(/>([^<>]+)</g), ...html.matchAll(/(?:placeholder|aria-label)="([^"]+)"/g)].map(match => match[1].trim())
    for (const key of panelKeys) {
      if (!br(key).includes('{')) expect(nodes, key).not.toContain(escape(br(key).trim()))
    }
  })
})

describe('Brazil remains unchanged', () => {
  it.each([
    [0, ['Jobs by Portal ERP · Portal empresarial', 'Área da empresa', 'Visão geral', 'Perfil', 'Abrir menu', 'Sair']],
    [3, ['Visão geral regional', 'Sua empresa', 'Vagas cadastradas', 'Vagas ativas', 'Vagas pausadas', 'Candidaturas', 'Status neste site: Aprovada.', '28/11/2026 · 7 candidatura(s)']],
    [6, ['CRUD de vagas', 'Minhas vagas', '2 vagas · limite de 5 ativas neste site.', 'Nova vaga', 'Área não informada', 'Local a definir', 'Salário a combinar', 'Página 1 de 2']],
    [9, ['ATS regional', 'Candidaturas', 'Candidato #2', 'Vaga #3', 'Recebida 28/11/2026', 'Recebida em data não informada', 'Alterar status']],
    [11, ['Banco de talentos opt-in', 'Buscar profissionais', 'Nome ou cargo', 'Ex.: consultor SAP', 'Pretensão mínima', 'Pretensão máxima', 'R$']],
    [12, ['1 profissional(is) encontrado(s)', 'Profissional', '3 ano(s)', 'Ver perfil autorizado →']],
  ] as Array<[number, string[]]>)('preserves original text in case %i', (index, texts) => {
    const html = renderCase(cases[index])
    for (const text of texts) expect(html).toContain(escape(text))
  })
  it('keeps optional translator compatibility for every company status', () => {
    expect(statusLabel('approved')).toBe('Aprovada')
    expect(statusLabel('pending')).toBe('Em análise')
    expect(statusLabel('rejected')).toBe('Rejeitada')
    expect(statusLabel('suspended')).toBe('Suspensa')
    expect(statusLabel()).toBe('Não informado')
    expect(statusLabel('other' as never)).toBe('Não informado')
    const t = vi.fn((key: MessageKey) => `translated:${key}`)
    expect(statusLabel('approved', t)).toBe('translated:panel.companyStatus.approved')
    expect(statusLabel(undefined, t)).toBe('translated:panel.companyStatus.unknown')
  })
  it('exposes translatable application label keys without changing the pipeline', () => {
    expect(Object.fromEntries(Object.entries(LABELS).map(([status, key]) => [status, br(key)]))).toEqual({ applied: 'Recebida', reviewing: 'Em análise', interview: 'Entrevista', accepted: 'Aceita', rejected: 'Rejeitada', withdrawn: 'Retirada' })
    expect(NEXT).toEqual({ applied: ['reviewing', 'rejected', 'withdrawn'], reviewing: ['interview', 'accepted', 'rejected', 'withdrawn'], interview: ['accepted', 'rejected', 'withdrawn'] })
  })
  it('preserves interpolated confirmations, fallbacks and summaries', () => {
    expect(br('panel.jobs.deleteConfirm', { title: 'SAP' })).toBe('Excluir definitivamente a vaga “SAP”?')
    expect(br('panel.candidates.reasonPrompt')).toBe('Motivo opcional para o histórico:')
    expect(br('panel.shared.page', { current: 2, total: 4 })).toBe('Página 2 de 4')
    expect(br('panel.talent.experienceYears', { count: 8 })).toBe(' · 8 ano(s)')
  })
})

describe('regional formatting and exclusive namespace', () => {
  it.each(sites)('uses the context locale for dates in %o', site => {
    const date = new Date('2026-11-28T12:00:00Z').toLocaleDateString(site.locale)
    expect(renderCase(cases[3], site)).toContain(date)
    expect(renderCase(cases[9], site)).toContain(date)
  })
  it.each(['CompanyShell', 'CompanyDashboard', 'CompanyJobs', 'CompanyCandidates', 'CompanyTalentSearch'])('%s contains no fixed Portuguese JSX or formatting', name => {
    const source = readFileSync(new URL(`./company/${name}.tsx`, import.meta.url), 'utf8')
    expect(source).not.toMatch(/\bt\('(?!panel\.)/)
    expect(source).not.toMatch(/toLocaleDateString\(['"]pt-BR['"]\)/)
    expect(source).not.toContain('placeholder="R$"')
    expect(source).not.toMatch(/(?:placeholder|aria-label)="[^"{}]*[À-úA-Za-z][^"{}]*"/)
    expect(source).not.toMatch(/window\.(?:confirm|prompt)\((?:['"`])/)
  })
})
