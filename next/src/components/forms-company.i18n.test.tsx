import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const hooks = vi.hoisted(() => ({ index: 0, cells: [] as unknown[] }))
const calls = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.stubGlobal('React', React)
vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react')
  return { ...actual,
    useState: (initial: unknown) => {
      const index = hooks.index++
      const value = index < hooks.cells.length ? hooks.cells[index] : typeof initial === 'function' ? initial() : initial
      return [value, vi.fn()]
    },
    useEffect: () => {},
  }
})
vi.mock('@/components/RegionalLink', () => ({ default: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...props}>{children}</a> }))
vi.mock('@/components/layout/BrandLockup', () => ({ BrandLockup: () => null }))
vi.mock('@/lib/regional-navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/lib/company-client', async () => ({ ...(await vi.importActual<typeof import('@/lib/company-client')>('@/lib/company-client')), companyFetch: calls.fetch, companyPath: (path: string) => `/bff/company/${path}`, companyAuthPath: (path: string) => `/bff/company/auth/${path}` }))

import { I18nProvider } from '@/i18n/client'
import { createT, getT, messagesFor, type MessageKey, type Messages } from '@/i18n'
import { ptBR } from '@/i18n/messages/pt-BR'
import { CompanyJobForm } from './company/CompanyJobForm'
import { CompanyProfileForm } from './company/CompanyProfileForm'
import { CompanyLogoUpload } from './company/CompanyLogoUpload'
import { CompanyUsers } from './company/CompanyUsers'
import { CompanyUsersNotice } from './company/CompanyUsersNotice'
import { CompanyInvitationAccept } from './company/CompanyInvitationAccept'
import { CompanyCandidateDetail } from './company/CompanyCandidateDetail'

const sites = [{ country_code: 'BR', locale: 'pt-BR' }, { country_code: 'MX', locale: 'es' }, { country_code: 'US', locale: 'en' }, { country_code: 'PT', locale: 'pt-PT' }]
const permissions = { manage_jobs: true, manage_company: true, manage_candidates: true, manage_users: true }
const company = { id: 1, company_name: 'ACME', status: 'pending' }
const session = { user_type: 'company', role: 'owner', permissions }
const profile = { company, companyUser: { role: 'owner' }, membership: { status: 'pending', site_code: 'XX', max_active_jobs: 5 } }
const fields = { company_name: 'ACME', cnpj: '', phone: '', website: '', sector: '', company_size: '', street_address: '', city: '', state: '', zip_code: '', description: '' }
const job = { title: '', area_id: '', area: '', seniority_level: '', work_modality: 'hybrid', contract_type: 'clt', description: '', requirements: '', responsibilities: '', benefits: '', min_salary: '', max_salary: '', city: '', state: '' }
const member = { id: 1, user_id: 1, name: 'Alex', email: 'alex@example.invalid', role: 'owner', is_active: true, permissions }
const team = { current_member_id: 1, current_role: 'owner', permissions, members: [member, { ...member, id: 2, name: 'Sam', role: 'hr' }, { ...member, id: 3, name: 'Kim', role: 'viewer', is_active: false }], invitations: [{ id: 9, email: 'invite@example.invalid', name: 'Pat', role: 'admin', expires_at: '2026-11-25T12:00:00Z' }] }
const invitation = { invitation: { email: 'invite@example.invalid', name: 'Alex', role: 'hr', expires_at: '2026-11-25' }, company_name: 'ACME', existing_user: false }
const candidate = { id: 1, full_name: 'Alex', years_experience: 3, access_level: 'applicant', has_resume_file: true, skills: ['SAP'], professional_summary: 'QA', portfolio_url: 'https://example.invalid', experiences: [{ job_title: 'QA', company_name: 'ACME', start_date: '2019-01-01', end_date: '2022-02-28' }], educations: [{ degree_name: 'MBA', major: 'QA', grade: 'A', start_date: '2018-01-01', completion_date: '2019-01-01' }], certifications: [{ name: 'SAP', issuing_organization: 'ACME', issue_date: '2020-01-01', expiration_date: '2026-01-01', credential_id: '123', credential_url: 'https://example.invalid' }], projects: [{ name: 'QA', role: 'Lead', technologies: 'React', project_url: 'https://example.invalid', repository_url: 'https://example.invalid', start_date: '2020-01-01', is_current: true }], languages: [{ name: 'English', proficiency: 'advanced' }], company_applications: [{ id: 1, job_id: 1, job_title: 'QA', status: 'applied', applied_at: '2026-11-25T00:00:00' }] }
const logoFile = new File(['image'], 'logo.png', { type: 'image/png' })
const noChange = () => {}

type Scenario = { name: string; render: () => React.ReactElement; cells: unknown[]; keys: MessageKey[] }
const scenarios: Scenario[] = [
  { name: 'new job', render: () => <CompanyJobForm />, cells: [job, [], [], [], [], [], false, false, '', true], keys: ['form.job.new', 'form.job.publish', 'form.job.regionNote', 'form.job.main', 'form.job.title', 'form.job.area', 'form.job.level', 'form.job.modality', 'form.job.contract', 'form.job.contract.clt', 'form.job.contract.pj', 'form.job.contract.internship', 'form.job.content', 'form.description', 'form.job.requirements', 'form.job.responsibilities', 'form.job.benefits', 'form.job.skillsHint', 'form.job.salaryLocation', 'form.job.minSalary', 'form.job.maxSalary', 'form.city', 'form.state', 'form.cancel'] },
  { name: 'edit job', render: () => <CompanyJobForm jobId="1" />, cells: [job, [], [], [], [], [], false, false, '', true], keys: ['form.job.editing', 'form.job.edit', 'form.saveChanges'] },
  { name: 'job loading', render: () => <CompanyJobForm />, cells: [job, [], [], [], [], [], true, false, '', true], keys: ['form.job.loading'] },
  { name: 'job denied', render: () => <CompanyJobForm />, cells: [job, [], [], [], [], [], false, false, '', false], keys: ['form.permissionDenied', 'form.job.permissionNote'] },
  { name: 'profile owner', render: () => <CompanyProfileForm />, cells: [profile, fields, false, '', '', session, null, false, '', ''], keys: ['form.profile.identity', 'form.profile.title', 'form.profile.regionNote', 'form.profile.sectorMissing', 'form.companyStatus.pending', 'form.profile.region', 'form.profile.info', 'form.profile.name', 'form.phone', 'form.website', 'form.profile.sector', 'form.profile.size', 'form.profile.size.small', 'form.profile.size.medium', 'form.profile.size.large', 'form.profile.size.enterprise', 'form.address', 'form.city', 'form.state', 'form.postalCode', 'form.profile.save'] },
  { name: 'profile read only', render: () => <CompanyProfileForm />, cells: [{ ...profile, companyUser: { role: 'viewer' } }, fields, false, '', '', null, null, false, '', ''], keys: ['form.profile.permissionNote', 'form.logo.permission'] },
  { name: 'profile loading', render: () => <CompanyProfileForm />, cells: [], keys: ['form.profile.loading'] },
  { name: 'logo optional', render: () => <CompanyLogoUpload optional file={null} onChange={noChange} />, cells: [], keys: ['form.logo.title', 'form.logo.optional', 'form.logo.formats', 'form.logo.registrationNote', 'form.logo.select'] },
  { name: 'logo current', render: () => <CompanyLogoUpload currentUrl="https://example.invalid/logo.png" file={logoFile} onChange={noChange} onUpload={noChange} onRemove={noChange} />, cells: [], keys: ['form.logo.profileNote', 'form.logo.selectAnother', 'form.logo.upload', 'form.logo.cancelSelection', 'form.logo.remove'] },
  { name: 'logo read only', render: () => <CompanyLogoUpload canManage={false} file={null} onChange={noChange} />, cells: [], keys: ['form.logo.permission'] },
  { name: 'users owner', render: () => <CompanyUsers />, cells: [team, [], { name: '', email: '', position: '', role: 'hr' }, 'https://example.invalid/invite', null, '', ''], keys: ['form.users.governance', 'form.users.title', 'form.users.description', 'form.users.deliveryUnavailable', 'form.copy', 'form.users.invite', 'form.name', 'form.workEmail', 'form.users.position', 'form.role.owner', 'form.role.admin', 'form.role.hr', 'form.role.viewer', 'form.users.createInvite', 'form.users.members', 'form.users.you', 'form.users.active', 'form.users.inactive', 'form.users.remove', 'form.users.reactivate', 'form.users.pending', 'form.users.renew', 'form.cancel', 'form.users.audit', 'form.users.noEvents'] },
  { name: 'users protected', render: () => <CompanyUsers />, cells: [{ ...team, permissions: { manage_users: false } }, [], {}, '', null, '', ''], keys: ['form.users.protected', 'form.users.permission'] },
  { name: 'users loading', render: () => <CompanyUsers />, cells: [], keys: ['form.users.loading'] },
  { name: 'users notice', render: () => <CompanyUsersNotice />, cells: [], keys: ['form.usersNotice.title', 'form.usersNotice.description', 'form.usersNotice.required', 'form.usersNotice.requirements'] },
  { name: 'invitation new account', render: () => <CompanyInvitationAccept token="abc" />, cells: [invitation, '', false, false, '', '', false], keys: ['form.invitation.home', 'form.invitation.title', 'form.email', 'form.invitation.newPassword', 'form.invitation.terms', 'form.invitation.privacy', 'form.invitation.accept', 'form.roleCode.hr'] },
  { name: 'invitation existing account', render: () => <CompanyInvitationAccept token="abc" />, cells: [{ ...invitation, existing_user: true }, '', false, false, '', '', false], keys: ['form.invitation.currentPassword'] },
  { name: 'invitation loading', render: () => <CompanyInvitationAccept token="abc" />, cells: [], keys: ['form.invitation.loading'] },
  { name: 'candidate applicant', render: () => <CompanyCandidateDetail candidateId="1" />, cells: [candidate, '', '', true, null], keys: ['form.candidate.back', 'form.candidate.titleMissing', 'form.candidate.summary', 'form.candidate.skills', 'form.candidate.workExperience', 'form.candidate.education', 'form.candidate.certifications', 'form.candidate.viewCredential', 'form.candidate.projects', 'form.candidate.viewProject', 'form.candidate.repository', 'form.candidate.languages', 'form.candidate.proficiency.advanced', 'form.candidate.application', 'form.status.applied', 'form.status.reviewing', 'form.status.rejected', 'form.status.withdrawn', 'form.candidate.changeStatus', 'form.candidate.resume', 'form.candidate.download', 'form.candidate.downloadNote', 'form.candidate.contact', 'form.candidate.emailMissing', 'form.candidate.portfolio', 'form.candidate.privacy', 'form.candidate.applicantPrivacy'] },
  { name: 'candidate discovery', render: () => <CompanyCandidateDetail candidateId="1" />, cells: [{ ...candidate, access_level: 'discovery' }, '', '', false, null], keys: ['form.candidate.skills', 'form.candidate.experiences', 'form.candidate.educations', 'form.candidate.certifications', 'form.candidate.projects', 'form.candidate.languages', 'form.candidate.discoveryPrivacy'] },
  { name: 'candidate loading', render: () => <CompanyCandidateDetail candidateId="1" />, cells: [], keys: ['form.profile.loading'] },
]
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function renderScenario(scenario: Scenario, site: (typeof sites)[number], messages = messagesFor(site)) {
  hooks.index = 0
  hooks.cells = scenario.cells
  return renderToStaticMarkup(<I18nProvider messages={messages} country={site.country_code} locale={site.locale}>{scenario.render()}</I18nProvider>)
}
afterEach(() => { hooks.index = 0; hooks.cells = []; calls.fetch.mockReset() })

describe.each(sites)('company forms in %o', site => {
  const t = getT(site)
  it.each(scenarios)('$name uses the active dictionary', scenario => {
    const html = renderScenario(scenario, site)
    for (const key of scenario.keys) {
      expect(html, key).toContain(escape(t(key)))
      // termos que coincidem entre idiomas (ex.: 'Formações' pt-BR/es) ou códigos técnicos (hr) não indicam PT fixo
      if (site.country_code !== 'BR' && t(key) !== ptBR[key] && !/^form\.roleCode\./.test(key) && !(ptBR[key] === 'Formações')) expect(html, key).not.toContain(escape(ptBR[key]))
    }
    expect(html).not.toMatch(/\b(?:form|meta\.form)\.[a-z][\w.]*[a-z]\b/)
  })

  it('keeps tax identification optional and uses the regional fiscal identifier', () => {
    const html = renderScenario(scenarios.find(scenario => scenario.name === 'profile owner')!, site)
    const identifier = { BR: 'CNPJ', MX: 'RFC', US: 'EIN', PT: 'NIF' }[site.country_code]
    expect(html).toContain(identifier!)
    const label = html.match(new RegExp(`<label[^>]*>[^<]*${identifier}[^<]*<input[^>]*>`))?.[0]
    expect(label).toBeTruthy()
    expect(label).not.toContain('required')
    if (site.country_code !== 'BR') expect(html).not.toContain('CNPJ')
  })

  it('formats calendar dates and durations without a hardcoded Brazilian locale', () => {
    const html = renderScenario(scenarios.find(scenario => scenario.name === 'candidate applicant')!, site)
    const date = new Date(Date.UTC(2026, 10, 25)).toLocaleDateString(site.locale, { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' })
    expect(html).toContain(escape(t('form.candidate.received', { date })))
    expect(html).toContain(escape(t('form.candidate.durationJoin', { years: t('form.candidate.durationYears', { count: 3 }), months: t('form.candidate.durationMonths', { count: 2 }) })))
    expect(html).toContain(escape(t('form.candidate.changeStatusLabel', { title: 'QA' })))
  })
})

// Foreign-language drafts are generated centrally, not by this task. Unique test
// translations additionally prove every visible string follows the provider,
// even before the central dictionaries receive new form.* translations.
describe.each(sites.slice(1))('no hardcoded Portuguese with provider %o', site => {
  const messages = { ...messagesFor(site) }
  for (const key of Object.keys(ptBR) as MessageKey[]) {
    if (key.startsWith('form.')) messages[key] = `[${site.locale}:${key}] ${ptBR[key].match(/\{\w+\}/g)?.join(' ') || ''}`
  }
  const t = createT(messages)
  it.each(scenarios)('$name routes labels through the provider', scenario => {
    const html = renderScenario(scenario, site, messages)
    for (const key of scenario.keys) expect(html, key).toContain(escape(t(key)))
    // Fixture content is neutral; remaining prose must come from our test dictionary.
    const prose = html.replace(/<[^>]*>/g, '').replace(/\[[^\]]+\]/g, '')
    expect(prose).not.toMatch(/Carregando|Não informado|Selecionar|Convite|Permissão|Informações|Privacidade|Descrição|Competências|Salvando|você|aceito|experiência|emitida em|válida até| de acesso|[0-9] anos| meses|Nota:|Credencial:|Tecnologias:|Papel:/)
  })
})

describe('Brazil compatibility', () => {
  it('preserves the original labels, fiscal field, dates and duration', () => {
    const profileHTML = renderScenario(scenarios.find(scenario => scenario.name === 'profile owner')!, sites[0])
    for (const text of ['Perfil da empresa', 'CNPJ / identificação fiscal (opcional)', 'Telefone', 'Estado', 'CEP', '1–50 pessoas', 'Papel: owner']) expect(profileHTML).toContain(text)
    const candidateHTML = renderScenario(scenarios.find(scenario => scenario.name === 'candidate applicant')!, sites[0])
    for (const text of ['3 anos de experiência', '3 anos e 2 meses', 'jan/2019 – fev/2022', 'Recebida em 25/11/2026', 'Alterar status: QA']) expect(candidateHTML).toContain(text)
    const invitationHTML = renderScenario(scenarios.find(scenario => scenario.name === 'invitation new account')!, sites[0]).replace(/<[^>]+>/g, '')
    expect(invitationHTML).toContain('Alex, você foi convidado para a equipe ACME como hr.')
    expect(invitationHTML).toContain('Li e aceito os Termos de Uso.')
    expect(invitationHTML).toContain('Li e aceito a Política de Privacidade.')
  })

  it('uses only the allowed prefixes and localized metadata on the six composing pages', () => {
    const routes = ['vagas/nova', 'vagas/[id]/editar', 'perfil', 'usuarios', 'candidatos/[id]', 'convite/[token]']
    for (const route of routes) {
      const source = readFileSync(resolve(process.cwd(), `src/app/(regional)/[country]/empresa/${route}/page.tsx`), 'utf8')
      expect(source).toContain('export async function generateMetadata')
      expect(source).toContain('getT(site)')
      expect(source).toMatch(/'meta\.form\.[\w]+'/)
      expect(source).not.toContain('export const metadata')
      expect(source).toContain('index: false, follow: false')
      if (route.startsWith('convite')) expect(source).toContain("referrer: 'no-referrer'")
    }
    for (const name of ['CompanyJobForm', 'CompanyProfileForm', 'CompanyLogoUpload', 'CompanyUsers', 'CompanyUsersNotice', 'CompanyInvitationAccept', 'CompanyCandidateDetail']) {
      const source = readFileSync(resolve(process.cwd(), `src/components/company/${name}.tsx`), 'utf8')
      for (const [, key] of source.matchAll(/\bt\('([^']+)'/g)) expect(key).toMatch(/^form\./)
      expect(source).not.toMatch(/toLocale(?:DateString|String)\('pt-BR'/)
    }
  })
})
