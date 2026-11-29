import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompanyCandidate } from '@/lib/company-types'

const hooks = vi.hoisted(() => ({ index: 0, cells: [] as unknown[] }))
vi.mock('react', async () => ({ ...(await vi.importActual<typeof import('react')>('react')),
  useState: () => [hooks.cells[hooks.index++], vi.fn()], useEffect: () => {},
}))
vi.mock('@/components/RegionalLink', () => ({ default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a href={href} {...props}>{children}</a> }))
import { I18nProvider } from '@/i18n/client'
import { messagesFor } from '@/i18n'
import { CompanyCandidateDetail } from './CompanyCandidateDetail'

const candidate: CompanyCandidate = {
  id: 1, full_name: 'Pessoa fictícia', current_title: 'Consultora ERP', professional_summary: 'Resumo profissional',
  email: 'secret@example.invalid', phone: 'SECRET-PHONE', skills: ['SAP'], access_level: 'applicant', has_resume_file: true,
  linkedin_url: 'https://example.invalid/linkedin', github_url: 'javascript:alert(1)',
  experiences: [{ id: 1, job_title: 'Cargo detalhado', company_name: 'Empresa anterior', start_date: '2019-01-01', end_date: '2022-02-28', description: 'Detalhe privado da experiência' }],
  educations: [{ degree_name: 'MBA', major: 'Gestão', institution_name: 'FGV' }],
  certifications: [{ name: 'Certificação', issuing_organization: 'SAP', credential_url: 'https://example.invalid/credencial' }, { name: 'Unsafe', issuing_organization: 'QA', credential_url: 'javascript:alert(1)' }],
  projects: [{ name: 'Projeto privado', description: 'Descrição' }], languages: [{ name: 'Inglês', proficiency: 'advanced' }],
  company_applications: [{ id: 1, job_id: 1, job_title: 'Vaga ERP', status: 'applied', applied_at: '2026-11-25T00:00:00' }, { id: 2, job_id: 2, job_title: 'Outra vaga', status: 'accepted' }],
}
function render(profile: CompanyCandidate, manage = true) {
  hooks.index = 0; hooks.cells = [profile, '', '', manage, null]
  return renderToStaticMarkup(<I18nProvider messages={messagesFor({ locale: 'pt-BR', country_code: 'BR' })} country="BR" locale="pt-BR"><CompanyCandidateDetail candidateId="1" /></I18nProvider>)
}
beforeEach(() => { vi.stubGlobal('React', React); vi.stubGlobal('window', { location: { pathname: '/br/empresa/candidatos/1' } }) })
afterEach(() => vi.unstubAllGlobals())

describe('company candidate detail privacy and mockup layout', () => {
  it('renders applicant dossier, all company applications, contact and protected download', () => {
    const html = render(candidate)
    for (const text of ['Experiência profissional', 'Formação acadêmica', 'Certificações', 'Projetos', 'Idiomas', 'Detalhe privado da experiência', 'secret@example.invalid', 'SECRET-PHONE', 'Baixar currículo', '25/11/2026', '3 anos e 2 meses', 'Outra vaga', 'Use-os somente para este processo seletivo.']) expect(html).toContain(text)
    expect(html).toContain('lg:sticky')
    expect(html).not.toContain('MOCKUP')
    expect(html).not.toContain('javascript:')
    expect(html.match(/<select/g)).toHaveLength(1) // Accepted is terminal.
  })
  it('fails closed for discovery even if accidental response contains contact, file and details', () => {
    const html = render({ ...candidate, access_level: 'discovery' })
    for (const text of ['Competências', 'Experiências', 'Formações', 'Certificações', 'Projetos', 'Idiomas', 'Este perfil foi encontrado na busca de talentos.']) expect(html).toContain(text)
    for (const text of ['Detalhe privado', 'Empresa anterior', 'secret@example.invalid', 'SECRET-PHONE', 'Baixar currículo', 'Projeto privado', 'Candidatura na sua empresa', 'Contato', '<select']) expect(html).not.toContain(text)
  })
  it('does not grant applicant UI when explicit access_level is missing', () => {
    const html = render({ ...candidate, access_level: undefined })
    expect(html).not.toContain('secret@example.invalid'); expect(html).not.toContain('Baixar currículo')
  })
  it('hides status mutation without manage_candidates and omits unavailable file', () => {
    const html = render({ ...candidate, has_resume_file: false }, false)
    expect(html).toContain('secret@example.invalid'); expect(html).not.toContain('<select')
    expect(html).not.toContain('Baixar currículo')
  })
  it('hides empty detail sections', () => {
    const html = render({ id: 4, full_name: 'Perfil mínimo', access_level: 'applicant' })
    for (const text of ['Experiência profissional', 'Formação acadêmica', 'Certificações', 'Projetos', 'Idiomas']) expect(html).not.toContain(text)
    expect(html).toContain('Cargo não informado'); expect(html).toContain('E-mail não informado.')
  })
})
