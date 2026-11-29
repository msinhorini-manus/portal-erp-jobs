'use client'

import { useT, useLocale } from '@/i18n/client'

import Link from '@/components/RegionalLink'
import { ArrowLeft, BriefcaseBusiness, Download, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react'
import { ReactNode, useEffect, useState } from 'react'

import { companyAuthPath, companyFetch, companyPath, CompanySession } from '@/lib/company-client'
import { CandidateCompanyApplication, CompanyCandidate } from '@/lib/company-types'
import { NEXT } from '@/lib/company-application-status'
import { professionalUrl } from '@/lib/company-candidate-profile'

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
  const t = useT()
  const locale = useLocale()
  const [candidate, setCandidate] = useState<CompanyCandidate | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [canManage, setCanManage] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  useEffect(() => {
    let active = true
    setCandidate(null); setError(''); setMessage('')
    companyFetch<CompanyCandidate>(companyPath(`candidates/${candidateId}`)).then(value => { if (active) setCandidate(value) }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : t('form.candidate.loadFailed')) })
    return () => { active = false }
  }, [candidateId])
  useEffect(() => { companyFetch<CompanySession>(companyAuthPath('me')).then(session => setCanManage(Boolean(session.permissions?.manage_candidates))).catch(() => setCanManage(false)) }, [])


  const statusLabels: Record<string, string> = { applied: t('form.status.applied'), reviewing: t('form.status.reviewing'), interview: t('form.status.interview'), accepted: t('form.status.accepted'), rejected: t('form.status.rejected'), withdrawn: t('form.status.withdrawn') }
  const statusLabel = (status: string) => statusLabels[status] || t('form.uninformed')
  function calendar(value?: string | null) {
    const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/)
    if (!match) return null
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null
    return { year, month, day }
  }
  function profileDate(value?: string | null, style: 'month' | 'year' | 'day' = 'month') {
    const date = calendar(value)
    if (!date) return t('form.uninformed')
    const timestamp = new Date(Date.UTC(date.year, date.month - 1, date.day))
    if (style === 'year') return String(date.year)
    if (style === 'day') return timestamp.toLocaleDateString(locale, { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' })
    const month = timestamp.toLocaleDateString(locale, { timeZone: 'UTC', month: 'short' }).replace(/\.$/, '')
    return `${month}/${date.year}`
  }
  function profilePeriod(start?: string | null, end?: string | null, current = false, style: 'month' | 'year' = 'month') {
    return t('form.candidate.period', { start: profileDate(start, style), end: current ? t('form.candidate.current') : profileDate(end, style) })
  }
  function experienceDuration(start?: string | null, end?: string | null, current = false) {
    const first = calendar(start)
    const now = new Date()
    const last = current ? { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 } : calendar(end)
    if (!first || !last) return ''
    const months = (last.year - first.year) * 12 + last.month - first.month + 1
    if (months < 1) return ''
    const years = Math.floor(months / 12), remainder = months % 12
    const yearText = years ? t(years === 1 ? 'form.candidate.durationYear' : 'form.candidate.durationYears', { count: years }) : ''
    const monthText = remainder ? t(remainder === 1 ? 'form.candidate.durationMonth' : 'form.candidate.durationMonths', { count: remainder }) : ''
    return yearText && monthText ? t('form.candidate.durationJoin', { years: yearText, months: monthText }) : yearText || monthText
  }
  function languageProficiency(value?: string) {
    const labels: Record<string, string> = { native: t('form.candidate.proficiency.native'), fluent: t('form.candidate.proficiency.fluent'), advanced: t('form.candidate.proficiency.advanced'), intermediate: t('form.candidate.proficiency.intermediate'), basic: t('form.candidate.proficiency.basic'), beginner: t('form.candidate.proficiency.basic') }
    return value ? labels[value.toLowerCase()] || value : t('form.uninformed')
  }

  async function transition(application: CandidateCompanyApplication, status: string) {
    if (!status || !canManage || candidate?.access_level !== 'applicant') return
    const reason = ['rejected', 'withdrawn'].includes(status) ? window.prompt(t('form.candidate.reason')) : null
    setBusy(application.id); setError(''); setMessage('')
    try {
      const result = await companyFetch<{ message?: string }>(companyPath(`applications/${application.id}`), { method: 'PUT', body: JSON.stringify({ status, reason: reason || undefined }) })
      const updated = await companyFetch<CompanyCandidate>(companyPath(`candidates/${candidateId}`))
      setCandidate(updated); setMessage(result.message || t('form.candidate.statusUpdated'))
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('form.candidate.updateFailed')) }
    finally { setBusy(null) }
  }

  if (!candidate) return error ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-700">{error}</div> : <p className="py-16 text-center text-slate-600">{t('form.profile.loading')}</p>
  // Fail closed: absence of the explicit applicant grant retains discovery UI.
  const applicant = candidate.access_level === 'applicant'
  const name = candidate.full_name || [candidate.first_name, candidate.last_name].filter(Boolean).join(' ') || t('form.candidate.fallbackName', { id: candidate.id })
  const skillName = (skill: string | { name?: string; skill_name?: string }) => typeof skill === 'string' ? skill : skill.name || skill.skill_name || ''
  const skills = candidate.skills?.filter(skill => Boolean(skillName(skill))) || []
  const competencies = <div className="flex flex-wrap gap-2">{skills.map((skill, index) => <span key={`${skillName(skill)}-${index}`} className="rounded-full bg-orange-50 px-3 py-1 text-sm font-medium text-orange-700">{skillName(skill)}</span>)}</div>

  return <div className="space-y-6">
    <Link href="/empresa/candidatos" className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-orange-600"><ArrowLeft className="h-4 w-4" /> {t('form.candidate.back')}</Link>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}
    {message && <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-800">{message}</div>}
    <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
      <main className="min-w-0 space-y-5 break-words">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-3xl font-bold text-slate-950">{name}</h2>
          <p className="mt-2 text-lg text-slate-600">{candidate.current_title || t('form.candidate.titleMissing')}</p>
          <div className="mt-5 flex flex-wrap gap-4 text-sm text-slate-600">
            {(candidate.city || candidate.state) && <span className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0" />{[candidate.city, candidate.state].filter(Boolean).join(', ')}</span>}
            {candidate.years_experience != null && <span className="flex items-center gap-2"><BriefcaseBusiness className="h-4 w-4 shrink-0" />{t(candidate.years_experience === 1 ? 'form.candidate.experienceYear' : 'form.candidate.experienceYears', { count: candidate.years_experience })}</span>}
          </div>
          {candidate.professional_summary && <div className="mt-6"><h3 className="font-bold">{t('form.candidate.summary')}</h3><p className="mt-2 whitespace-pre-wrap leading-7 text-slate-700">{candidate.professional_summary}</p></div>}
          {applicant && skills.length > 0 && <div className="mt-5" aria-label={t('form.candidate.skills')}>{competencies}</div>}
        </section>
        {!applicant && <>
          {skills.length > 0 && <Section title={t('form.candidate.skills')}>{competencies}</Section>}
          <section className="grid gap-4 sm:grid-cols-2">{[[t('form.candidate.experiences'), candidate.experiences], [t('form.candidate.educations'), candidate.educations], [t('form.candidate.certifications'), candidate.certifications], [t('form.candidate.projects'), candidate.projects], [t('form.candidate.languages'), candidate.languages]].map(([label, items]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-2xl font-bold text-[#003570]">{Array.isArray(items) ? items.length : 0}</p><p className="text-sm text-slate-600">{String(label)}</p></div>)}</section>
        </>}
        {applicant && <>
          {!!candidate.experiences?.length && <Section title={t('form.candidate.workExperience')}>{candidate.experiences.map((item, i) => {
            const duration = experienceDuration(item.start_date, item.end_date, item.is_current_job)
            return <Entry key={item.id ?? i}><p className="font-semibold text-slate-900">{item.job_title}</p><p className="text-sm text-slate-600">{[item.company_name, [item.city, item.state].filter(Boolean).join(', ') || item.country].filter(Boolean).join(' · ')}</p><p className="text-xs text-slate-500">{profilePeriod(item.start_date, item.end_date, item.is_current_job)}{duration ? ` · ${duration}` : ''}</p><Description text={item.description} /></Entry>
          })}</Section>}
          {!!candidate.educations?.length && <Section title={t('form.candidate.education')}>{candidate.educations.map((item, i) => <Entry key={item.id ?? i}><p className="font-semibold text-slate-900">{[item.degree_name, item.major].filter(Boolean).join(t('form.candidate.degreeJoin'))}</p><p className="text-sm text-slate-600">{item.institution_name}</p><p className="text-xs text-slate-500">{profilePeriod(item.start_date, item.completion_date, false, 'year')}</p>{item.grade && <p className="text-sm text-slate-600">{t('form.candidate.grade', { grade: item.grade })}</p>}</Entry>)}</Section>}
          {!!candidate.certifications?.length && <Section title={t('form.candidate.certifications')}>{candidate.certifications.map((item, i) => <Entry key={item.id ?? i}><p className="font-semibold text-slate-900">{item.name}</p><p className="text-sm text-slate-600">{item.issuing_organization}</p><p className="text-xs text-slate-500">{item.issue_date ? t('form.candidate.issued', { date: profileDate(item.issue_date) }) : t('form.candidate.issueMissing')}{item.expiration_date ? t('form.candidate.validUntil', { date: profileDate(item.expiration_date) }) : ''}{professionalUrl(item.credential_url) && <> · <ProfessionalLink url={item.credential_url}>{t('form.candidate.viewCredential')}</ProfessionalLink></>}</p>{item.credential_id && <p className="text-xs text-slate-500">{t('form.candidate.credential', { id: item.credential_id })}</p>}<Description text={item.description} /></Entry>)}</Section>}
          {!!candidate.projects?.length && <Section title={t('form.candidate.projects')}>{candidate.projects.map((item, i) => <Entry key={item.id ?? i}><p className="font-semibold text-slate-900">{item.name}</p>{item.role && <p className="text-sm text-slate-600">{t('form.candidate.role', { role: item.role })}</p>}<p className="text-xs text-slate-500">{profilePeriod(item.start_date, item.end_date, item.is_current, 'year')}</p><Description text={item.description} />{item.technologies && <Description text={t('form.candidate.technologies', { technologies: item.technologies })} />}<div className="mt-2 flex flex-wrap gap-3 text-sm"><ProfessionalLink url={item.project_url}>{t('form.candidate.viewProject')}</ProfessionalLink><ProfessionalLink url={item.repository_url}>{t('form.candidate.repository')}</ProfessionalLink></div></Entry>)}</Section>}
          {!!candidate.languages?.length && <Section title={t('form.candidate.languages')}><div className="flex flex-wrap gap-3">{candidate.languages.map((item, i) => <span key={item.id ?? i} className="rounded-lg border border-slate-200 px-3 py-2 text-sm"><b>{item.name}</b> · {languageProficiency(item.proficiency)}</span>)}</div></Section>}
        </>}
      </main>
      <aside className="min-w-0 self-start space-y-4 break-words lg:sticky lg:top-4">
        {applicant && <>
          <section className="rounded-xl border-2 border-orange-200 bg-white p-5"><h3 className="font-bold">{t('form.candidate.application')}</h3><div className="divide-y divide-slate-200">{(candidate.company_applications || []).map(application => <div key={application.id} className="py-3 first:pb-3 last:pb-0"><p className="font-semibold text-slate-900">{application.job_title || t('form.candidate.job', { id: application.job_id })}</p><p className="text-xs text-slate-500">{application.applied_at ? t('form.candidate.received', { date: profileDate(application.applied_at, 'day') }) : t('form.candidate.dateMissing')}</p><span className="mt-3 inline-block rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{statusLabel(application.status)}</span>{canManage && (NEXT[application.status] || []).length > 0 && <select aria-label={t('form.candidate.changeStatusLabel', { title: application.job_title || t('form.candidate.job', { id: application.job_id }) })} disabled={busy !== null} value="" onChange={event => { void transition(application, event.target.value) }} className="mt-4 w-full min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"><option value="" disabled>{t('form.candidate.changeStatus')}</option>{NEXT[application.status].map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}</select>}</div>)}</div></section>
          {candidate.has_resume_file && <section className="rounded-xl border border-slate-200 bg-white p-5"><h3 className="font-bold">{t('form.candidate.resume')}</h3><a href={companyPath(`candidates/${candidate.id}/resume-file`)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-portal-dark px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"><Download className="h-4 w-4 shrink-0" /> {t('form.candidate.download')}</a><p className="mt-2 text-xs text-slate-500">{t('form.candidate.downloadNote')}</p></section>}
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h3 className="font-bold">{t('form.candidate.contact')}</h3>{candidate.email ? <p className="mt-4 flex items-start gap-2 text-sm text-slate-700"><Mail className="h-4 w-4 shrink-0 text-orange-500" /><span className="min-w-0 break-all">{candidate.email}</span></p> : <p className="mt-3 text-sm text-slate-600">{t('form.candidate.emailMissing')}</p>}{candidate.phone && <p className="mt-3 flex items-center gap-2 text-sm text-slate-700"><Phone className="h-4 w-4 shrink-0 text-orange-500" />{candidate.phone}</p>}<div className="mt-3 flex flex-wrap gap-3 text-sm"><ProfessionalLink url={candidate.linkedin_url}>{t('form.candidate.linkedin')}</ProfessionalLink><ProfessionalLink url={candidate.github_url}>{t('form.candidate.github')}</ProfessionalLink><ProfessionalLink url={candidate.portfolio_url}>{t('form.candidate.portfolio')}</ProfessionalLink></div></section>
        </>}
        <section className="rounded-xl border border-blue-200 bg-blue-50 p-5 text-sm leading-6 text-blue-900"><h3 className="flex items-center gap-2 font-bold"><ShieldCheck className="h-5 w-5 shrink-0" /> {t('form.candidate.privacy')}</h3><p className="mt-2">{applicant ? t('form.candidate.applicantPrivacy') : t('form.candidate.discoveryPrivacy')}</p></section>
      </aside>
    </div>
  </div>
}
