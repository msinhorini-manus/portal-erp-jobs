'use client'

import Link from '@/components/RegionalLink'
import { ArrowLeft, BriefcaseBusiness, Download, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react'
import { ReactNode, useEffect, useState } from 'react'

import { companyAuthPath, companyFetch, companyPath, CompanySession } from '@/lib/company-client'
import { CandidateCompanyApplication, CompanyCandidate } from '@/lib/company-types'
import { LABELS, NEXT } from '@/lib/company-application-status'
import { experienceDuration, languageProficiency, professionalUrl, profileDate, profilePeriod } from '@/lib/company-candidate-profile'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-xl border border-slate-200 bg-white p-6"><h3 className="text-xl font-bold text-slate-950">{title}</h3><div className="mt-4 space-y-5">{children}</div></section>
}
function Entry({ children }: { children: ReactNode }) {
  return <div className="border-l-2 border-orange-300 pl-4">{children}</div>
}
function Description({ text }: { text?: string | null }) {
  return text ? <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{text}</p> : null
}
function ProfessionalLink({ url, children }: { url?: string | null; children: ReactNode }) {
  const safe = professionalUrl(url)
  return safe ? <a href={safe} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline hover:text-blue-900">{children}</a> : null
}

export function CompanyCandidateDetail({ candidateId }: { candidateId: string }) {
  const [candidate, setCandidate] = useState<CompanyCandidate | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [canManage, setCanManage] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  useEffect(() => {
    let active = true
    setCandidate(null); setError(''); setMessage('')
    companyFetch<CompanyCandidate>(companyPath(`candidates/${candidateId}`)).then(value => { if (active) setCandidate(value) }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o candidato.') })
    return () => { active = false }
  }, [candidateId])
  useEffect(() => { companyFetch<CompanySession>(companyAuthPath('me')).then(session => setCanManage(Boolean(session.permissions?.manage_candidates))).catch(() => setCanManage(false)) }, [])

  async function transition(application: CandidateCompanyApplication, status: string) {
    if (!status || !canManage || candidate?.access_level !== 'applicant') return
    const reason = ['rejected', 'withdrawn'].includes(status) ? window.prompt('Motivo opcional para o histórico:') : null
    setBusy(application.id); setError(''); setMessage('')
    try {
      const result = await companyFetch<{ message?: string }>(companyPath(`applications/${application.id}`), { method: 'PUT', body: JSON.stringify({ status, reason: reason || undefined }) })
      const updated = await companyFetch<CompanyCandidate>(companyPath(`candidates/${candidateId}`))
      setCandidate(updated); setMessage(result.message || 'Status atualizado.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Não foi possível atualizar a candidatura.') }
    finally { setBusy(null) }
  }

  if (!candidate) return error ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-700">{error}</div> : <p className="py-16 text-center text-slate-600">Carregando perfil...</p>
  // Fail closed: absence of the explicit applicant grant retains discovery UI.
  const applicant = candidate.access_level === 'applicant'
  const name = candidate.full_name || [candidate.first_name, candidate.last_name].filter(Boolean).join(' ') || `Candidato #${candidate.id}`
  const skillName = (skill: string | { name?: string; skill_name?: string }) => typeof skill === 'string' ? skill : skill.name || skill.skill_name || ''
  const skills = candidate.skills?.filter(skill => Boolean(skillName(skill))) || []
  const competencies = <div className="flex flex-wrap gap-2">{skills.map((skill, index) => <span key={`${skillName(skill)}-${index}`} className="rounded-full bg-orange-50 px-3 py-1 text-sm font-medium text-orange-700">{skillName(skill)}</span>)}</div>

  return <div className="space-y-6">
    <Link href="/empresa/candidatos" className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-orange-600"><ArrowLeft className="h-4 w-4" /> Voltar ao ATS</Link>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}
    {message && <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-800">{message}</div>}
    <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
      <main className="min-w-0 space-y-5 break-words">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-3xl font-bold text-slate-950">{name}</h2>
          <p className="mt-2 text-lg text-slate-600">{candidate.current_title || 'Cargo não informado'}</p>
          <div className="mt-5 flex flex-wrap gap-4 text-sm text-slate-600">
            {(candidate.city || candidate.state) && <span className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0" />{[candidate.city, candidate.state].filter(Boolean).join(', ')}</span>}
            {candidate.years_experience != null && <span className="flex items-center gap-2"><BriefcaseBusiness className="h-4 w-4 shrink-0" />{candidate.years_experience} {candidate.years_experience === 1 ? 'ano' : 'anos'} de experiência</span>}
          </div>
          {candidate.professional_summary && <div className="mt-6"><h3 className="font-bold">Resumo profissional</h3><p className="mt-2 whitespace-pre-wrap leading-7 text-slate-700">{candidate.professional_summary}</p></div>}
          {applicant && skills.length > 0 && <div className="mt-5" aria-label="Competências">{competencies}</div>}
        </section>
        {!applicant && <>
          {skills.length > 0 && <Section title="Competências">{competencies}</Section>}
          <section className="grid gap-4 sm:grid-cols-2">{[['Experiências', candidate.experiences], ['Formações', candidate.educations], ['Certificações', candidate.certifications], ['Projetos', candidate.projects], ['Idiomas', candidate.languages]].map(([label, items]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-2xl font-bold text-[#003570]">{Array.isArray(items) ? items.length : 0}</p><p className="text-sm text-slate-600">{String(label)}</p></div>)}</section>
        </>}
        {applicant && <>
          {!!candidate.experiences?.length && <Section title="Experiência profissional">{candidate.experiences.map((item, i) => {
            const duration = experienceDuration(item.start_date, item.end_date, item.is_current_job)
            return <Entry key={item.id ?? i}><p className="font-semibold text-slate-900">{item.job_title}</p><p className="text-sm text-slate-600">{[item.company_name, [item.city, item.state].filter(Boolean).join(', ') || item.country].filter(Boolean).join(' · ')}</p><p className="text-xs text-slate-500">{profilePeriod(item.start_date, item.end_date, item.is_current_job)}{duration ? ` · ${duration}` : ''}</p><Description text={item.description} /></Entry>
          })}</Section>}
          {!!candidate.educations?.length && <Section title="Formação acadêmica">{candidate.educations.map((item, i) => <Entry key={item.id ?? i}><p className="font-semibold text-slate-900">{[item.degree_name, item.major].filter(Boolean).join(' em ')}</p><p className="text-sm text-slate-600">{item.institution_name}</p><p className="text-xs text-slate-500">{profilePeriod(item.start_date, item.completion_date, false, 'year')}</p>{item.grade && <p className="text-sm text-slate-600">Nota: {item.grade}</p>}</Entry>)}</Section>}
          {!!candidate.certifications?.length && <Section title="Certificações">{candidate.certifications.map((item, i) => <Entry key={item.id ?? i}><p className="font-semibold text-slate-900">{item.name}</p><p className="text-sm text-slate-600">{item.issuing_organization}</p><p className="text-xs text-slate-500">{item.issue_date ? `emitida em ${profileDate(item.issue_date)}` : 'Emissão não informada'}{item.expiration_date ? ` · válida até ${profileDate(item.expiration_date)}` : ''}{professionalUrl(item.credential_url) && <> · <ProfessionalLink url={item.credential_url}>ver credencial</ProfessionalLink></>}</p>{item.credential_id && <p className="text-xs text-slate-500">Credencial: {item.credential_id}</p>}<Description text={item.description} /></Entry>)}</Section>}
          {!!candidate.projects?.length && <Section title="Projetos">{candidate.projects.map((item, i) => <Entry key={item.id ?? i}><p className="font-semibold text-slate-900">{item.name}</p>{item.role && <p className="text-sm text-slate-600">Papel: {item.role}</p>}<p className="text-xs text-slate-500">{profilePeriod(item.start_date, item.end_date, item.is_current, 'year')}</p><Description text={item.description} />{item.technologies && <Description text={`Tecnologias: ${item.technologies}`} />}<div className="mt-2 flex flex-wrap gap-3 text-sm"><ProfessionalLink url={item.project_url}>Ver projeto</ProfessionalLink><ProfessionalLink url={item.repository_url}>Repositório</ProfessionalLink></div></Entry>)}</Section>}
          {!!candidate.languages?.length && <Section title="Idiomas"><div className="flex flex-wrap gap-3">{candidate.languages.map((item, i) => <span key={item.id ?? i} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><b>{item.name}</b> · {languageProficiency(item.proficiency)}</span>)}</div></Section>}
        </>}
      </main>
      <aside className="min-w-0 self-start space-y-4 break-words lg:sticky lg:top-4">
        {applicant && <>
          <section className="rounded-xl border-2 border-orange-200 bg-white p-5"><h3 className="font-bold">Candidatura na sua empresa</h3><div className="divide-y divide-slate-200">{(candidate.company_applications || []).map(application => <div key={application.id} className="py-3 first:pb-3 last:pb-0"><p className="font-semibold text-slate-900">{application.job_title || `Vaga #${application.job_id}`}</p><p className="text-xs text-slate-500">{application.applied_at ? `Recebida em ${profileDate(application.applied_at, 'day')}` : 'Data não informada'}</p><span className="mt-3 inline-block rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{LABELS[application.status] || 'Não informado'}</span>{canManage && (NEXT[application.status] || []).length > 0 && <select aria-label={`Alterar status: ${application.job_title}`} disabled={busy !== null} value="" onChange={event => { void transition(application, event.target.value) }} className="mt-4 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"><option value="" disabled>Alterar status</option>{NEXT[application.status].map(value => <option key={value} value={value}>{LABELS[value]}</option>)}</select>}</div>)}</div></section>
          {candidate.has_resume_file && <section className="rounded-xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Currículo</h3><a href={companyPath(`candidates/${candidate.id}/resume-file`)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-portal-dark px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"><Download className="h-4 w-4 shrink-0" /> Baixar currículo</a><p className="mt-2 text-xs text-slate-500">O download fica registrado.</p></section>}
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h3 className="font-bold">Contato</h3>{candidate.email ? <p className="mt-4 flex items-start gap-2 text-sm text-slate-700"><Mail className="h-4 w-4 shrink-0 text-orange-500" /><span className="min-w-0 break-all">{candidate.email}</span></p> : <p className="mt-3 text-sm text-slate-600">E-mail não informado.</p>}{candidate.phone && <p className="mt-3 flex items-center gap-2 text-sm text-slate-700"><Phone className="h-4 w-4 shrink-0 text-orange-500" />{candidate.phone}</p>}<div className="mt-3 flex flex-wrap gap-3 text-sm"><ProfessionalLink url={candidate.linkedin_url}>LinkedIn</ProfessionalLink><ProfessionalLink url={candidate.github_url}>GitHub</ProfessionalLink><ProfessionalLink url={candidate.portfolio_url}>Portfólio</ProfessionalLink></div></section>
        </>}
        <section className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-sm leading-6 text-blue-900"><h3 className="flex items-center gap-2 font-bold"><ShieldCheck className="h-5 w-5 shrink-0" /> Privacidade</h3><p className="mt-2">{applicant ? 'Os dados de contato aparecem porque esta pessoa se candidatou a uma vaga da sua empresa. Use-os somente para este processo seletivo.' : 'Este perfil foi encontrado na busca de talentos. Os dados de contato só aparecem quando a pessoa se candidata a uma vaga da sua empresa.'}</p></section>
      </aside>
    </div>
  </div>
}
