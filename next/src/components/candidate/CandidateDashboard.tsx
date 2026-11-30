'use client'
import { publicJobRelativePath, type PublicJobUrlData } from '@/lib/public-job-url'
import { browserRegionalPath } from '@/lib/regional-routes'
import { resumePath } from '@/lib/route-i18n'

import Link from '@/components/RegionalLink'
import { useRouter } from '@/lib/regional-navigation'
import { useCountry, useLocale, useT } from '@/i18n/client'
import { FormEvent, useEffect, useMemo, useState } from 'react'
import { BriefcaseBusiness, FileText, LogOut, Search, Settings, UserRoundCheck } from 'lucide-react'

import { authPath, candidateFetch, candidatePath, CandidateSession, clearLegacyCandidateSession } from '@/lib/candidate-client'

type Job = PublicJobUrlData & {
  id: number
  title: string
  company_name?: string
  location?: string
  city?: string
  state?: string
  salary?: string
  contract_type?: string
  work_modality?: string
  description?: string
  skills?: Array<string | { name?: string }>
  created_at?: string
}

type Application = {
  id: number
  job_id: number
  status: string
  applied_at?: string
  job?: Job
}

type Profile = {
  id: number
  first_name: string
  last_name: string
  full_name: string
  email: string
  phone?: string
  current_title?: string
  curriculo_publico?: boolean
  site_membership?: { is_discoverable: boolean }
}

type Resume = {
  candidate?: Profile
  experiences?: unknown[]
  educations?: unknown[]
  skills?: unknown[]
  certifications?: unknown[]
  projects?: unknown[]
  languages?: unknown[]
}

function skillName(skill: string | { name?: string }) {
  return typeof skill === 'string' ? skill : skill.name || ''
}

export function CandidateDashboard(_props: { locale?: string } = {}) {
  const router = useRouter()
  const t = useT()
  const locale = useLocale()
  const country = useCountry()
  const STATUS: Record<string, { label: string; className: string }> = {
    applied: { label: t('cand.status.applied'), className: 'bg-amber-100 text-amber-800' },
    reviewing: { label: t('cand.status.reviewing'), className: 'bg-blue-100 text-blue-800' },
    interview: { label: t('cand.status.interview'), className: 'bg-purple-100 text-purple-800' },
    accepted: { label: t('cand.status.accepted'), className: 'bg-green-100 text-green-800' },
    rejected: { label: t('cand.status.rejected'), className: 'bg-red-100 text-red-800' },
    withdrawn: { label: t('cand.status.withdrawn'), className: 'bg-slate-100 text-slate-700' },
  }
  const [consentPending, setConsentPending] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('consent') === '1')
  const [tab, setTab] = useState<'jobs' | 'applications' | 'resume' | 'profile'>('jobs')
  const [session, setSession] = useState<CandidateSession | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [resume, setResume] = useState<Resume | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [applications, setApplications] = useState<Application[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<number | string | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function load() {
    try {
      setLoading(true)
      const [me, profileData, apps, resumeData, jobsResponse] = await Promise.all([
        candidateFetch<CandidateSession>(authPath('me')),
        candidateFetch<Profile>(candidatePath('profile')),
        candidateFetch<{ applications: Application[] }>(candidatePath('applications?per_page=100')),
        candidateFetch<Resume>(candidatePath('resume')),
        fetch(browserRegionalPath('/api/jobs/?per_page=100'), { cache: 'no-store' }).then(async response => {
          if (!response.ok) throw new Error(t('cand.error.loadJobs'))
          return response.json() as Promise<{ jobs: Job[] }>
        }),
      ])
      setSession(me)
      setProfile(profileData)
      setPhone(profileData.phone || '')
      setApplications(apps.applications || [])
      setResume(resumeData)
      setJobs(jobsResponse.jobs || [])
    } catch (reason) {
      const status = (reason as { status?: number }).status
      if (status === 401 || status === 403) {
        router.replace('/candidato/login')
        return
      }
      setError(reason instanceof Error ? reason.message : t('cand.error.loadPanel'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    clearLegacyCandidateSession()
    void load()
  }, [])

  const appliedJobs = useMemo(() => new Set(applications.map(item => item.job_id)), [applications])
  const visibleJobs = useMemo(() => {
    const term = search.trim().toLocaleLowerCase(locale)
    if (!term) return jobs
    return jobs.filter(job => [job.title, job.company_name, job.location, job.city, job.state, job.description]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase(locale)
      .includes(term))
  }, [jobs, search, locale])
  const visibleApplications = applications.filter(item => !statusFilter || item.status === statusFilter)
  const resumeItems = [resume?.experiences, resume?.educations, resume?.skills, resume?.certifications, resume?.projects, resume?.languages]
    .reduce((total, items) => total + (items?.length || 0), 0)

  function notify(text: string, kind: 'success' | 'error' = 'success') {
    if (kind === 'success') { setMessage(text); setError('') } else { setError(text); setMessage('') }
    window.setTimeout(() => { setMessage(''); setError('') }, 5000)
  }

  async function apply(jobId: number) {
    setBusy(jobId)
    try {
      await candidateFetch(candidatePath('applications'), { method: 'POST', body: JSON.stringify({ job_id: jobId }) })
      notify(t('cand.application.sent'))
      await load()
      setTab('applications')
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t('cand.error.apply'), 'error')
    } finally { setBusy(null) }
  }

  async function withdraw(applicationId: number) {
    setBusy(`withdraw-${applicationId}`)
    try {
      await candidateFetch(candidatePath(`applications/${applicationId}`), { method: 'DELETE' })
      notify(t('cand.application.withdrawn'))
      await load()
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t('cand.error.withdraw'), 'error')
    } finally { setBusy(null) }
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault()
    setBusy('profile')
    try {
      await candidateFetch(candidatePath('profile'), { method: 'PUT', body: JSON.stringify({ phone }) })
      notify(t('cand.profile.updated'))
      await load()
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t('cand.error.updateProfile'), 'error')
    } finally { setBusy(null) }
  }

  async function togglePrivacy() {
    setBusy('privacy')
    try {
      const current = Boolean(profile?.site_membership?.is_discoverable ?? profile?.curriculo_publico)
      await candidateFetch(candidatePath('privacy'), { method: 'PATCH', body: JSON.stringify({ is_discoverable: !current }) })
      notify(!current ? t('cand.privacy.visibleNotice') : t('cand.privacy.privateNotice'))
      await load()
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : t('cand.error.updatePrivacy'), 'error')
    } finally { setBusy(null) }
  }

  async function logout() {
    try { await candidateFetch(authPath('logout'), { method: 'POST' }) } finally {
      router.replace('/candidato/login')
      router.refresh()
    }
  }

  const showConsent = consentPending && profile && !profile.site_membership?.is_discoverable
  async function answerConsent(allow: boolean) {
    setConsentPending(false)
    if (typeof window !== 'undefined') window.history.replaceState(null, '', window.location.pathname)
    if (allow) await togglePrivacy()
  }
  if (loading) return <div className="mx-auto max-w-7xl px-4 py-20 text-center text-slate-600">{t('cand.loading')}</div>

  const tabs = [
    { id: 'jobs' as const, label: t('cand.tab.jobs'), icon: Search },
    { id: 'applications' as const, label: t('cand.tab.applications'), icon: UserRoundCheck },
    { id: 'resume' as const, label: t('cand.tab.resume'), icon: FileText },
    { id: 'profile' as const, label: t('cand.tab.profile'), icon: Settings },
  ]

  return (
    <section className="min-h-[70vh] bg-slate-50">
      {showConsent && (
        <div role="dialog" aria-labelledby="consent-title" className="border-b border-blue-200 bg-blue-50">
          <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div><h2 id="consent-title" className="font-bold text-blue-950">{t('consent.title')}</h2><p className="mt-1 max-w-3xl text-sm text-blue-900">{t('consent.body')}</p></div>
            <div className="flex gap-2"><button onClick={() => answerConsent(true)} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">{t('consent.allow')}</button><button onClick={() => answerConsent(false)} className="rounded-lg border border-blue-300 bg-white px-4 py-2 text-sm font-semibold text-blue-900 hover:bg-blue-100">{t('consent.keep')}</button></div>
          </div>
        </div>
      )}
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div><p className="text-sm font-medium text-blue-700">Jobs by Portal ERP · {session?.site_code}</p><h1 className="font-display text-2xl font-bold text-slate-950">{profile?.full_name || session?.candidate?.full_name || t('cand.area')}</h1><p className="text-sm text-slate-600">{session?.email}</p></div>
          <button onClick={logout} className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><LogOut className="h-4 w-4" /> {t('cand.logout')}</button>
        </div>
        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4">
          {tabs.map(item => <button key={item.id} onClick={() => setTab(item.id)} className={`flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold ${tab === item.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}><item.icon className="h-4 w-4" />{item.label}</button>)}
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-8">
        {message && <div className="mb-5 rounded-lg border border-green-200 bg-green-50 p-4 text-green-800">{message}</div>}
        {error && <div className="mb-5 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{error}</div>}

        {tab === 'jobs' && <div className="space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><h2 className="text-2xl font-bold text-slate-950">{t('cand.jobs.title')}</h2><input className="w-full rounded-lg border border-slate-300 px-4 py-2 sm:max-w-sm" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('cand.jobs.searchPlaceholder')} /></div>
          <p className="text-sm text-slate-600">{t('cand.jobs.found', { count: visibleJobs.length })}</p>
          <div className="grid gap-4">{visibleJobs.map(job => <article key={job.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between"><div><h3 className="text-xl font-bold text-slate-950">{job.title}</h3><p className="mt-1 text-sm text-slate-600">{job.is_company_hidden ? t('cand.company.confidential') : job.company_name || t('cand.company.fallback')} · {job.location || [job.city, job.state].filter(Boolean).join(', ') || t('cand.jobs.locationFallback')}</p><p className="mt-3 line-clamp-2 text-slate-700">{job.description}</p><div className="mt-3 flex flex-wrap gap-2">{job.skills?.slice(0, 6).map((skill, index) => <span key={`${skillName(skill)}-${index}`} className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">{skillName(skill)}</span>)}</div></div><div className="flex shrink-0 gap-2"><Link href={publicJobRelativePath(job, locale, country)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">{t('cand.jobs.details')}</Link><button onClick={() => apply(job.id)} disabled={appliedJobs.has(job.id) || busy === job.id} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300">{appliedJobs.has(job.id) ? t('cand.jobs.applied') : busy === job.id ? t('cand.jobs.sending') : t('cand.jobs.apply')}</button></div></div></article>)}</div>
        </div>}

        {tab === 'applications' && <div className="space-y-5"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><h2 className="text-2xl font-bold text-slate-950">{t('cand.applications.title')}</h2><select className="rounded-lg border border-slate-300 px-4 py-2" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">{t('cand.applications.allStatuses')}</option>{Object.entries(STATUS).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select></div>{visibleApplications.length === 0 ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-slate-600">{t('cand.applications.empty')}</div> : <div className="grid gap-4">{visibleApplications.map(item => { const state = STATUS[item.status] || { label: item.status, className: 'bg-slate-100 text-slate-700' }; return <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div><h3 className="text-lg font-bold">{item.job ? <Link href={publicJobRelativePath(item.job, locale, country)}>{item.job.title}</Link> : t('cand.applications.jobFallback', { id: item.job_id })}</h3><p className="text-sm text-slate-600">{item.job?.is_company_hidden ? t('cand.company.confidential') : item.job?.company_name} {item.applied_at ? `· ${new Date(item.applied_at).toLocaleDateString(locale)}` : ''}</p></div><div className="flex items-center gap-2"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${state.className}`}>{state.label}</span>{['applied', 'reviewing', 'interview'].includes(item.status) && <button onClick={() => withdraw(item.id)} disabled={busy === `withdraw-${item.id}`} className="text-sm font-semibold text-red-600 hover:underline">{t('cand.applications.withdraw')}</button>}</div></div></article>})}</div>}</div>}

        {tab === 'resume' && <div className="grid gap-5 lg:grid-cols-[2fr_1fr]"><div className="rounded-xl border border-slate-200 bg-white p-6"><div className="flex items-center justify-between"><div><h2 className="text-2xl font-bold">{t('cand.resume.title')}</h2><p className="mt-1 text-slate-600">{t('cand.resume.items', { count: resumeItems })}</p></div><FileText className="h-9 w-9 text-blue-600" /></div><div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">{[[t('cand.resume.experiences'), resume?.experiences], [t('cand.resume.educations'), resume?.educations], [t('cand.resume.skills'), resume?.skills], [t('cand.resume.certifications'), resume?.certifications], [t('cand.resume.projects'), resume?.projects], [t('cand.resume.languages'), resume?.languages]].map(([label, items]) => <div key={String(label)} className="rounded-lg bg-slate-50 p-4"><p className="text-2xl font-bold text-blue-700">{Array.isArray(items) ? items.length : 0}</p><p className="text-sm text-slate-600">{String(label)}</p></div>)}</div><Link href={resumePath(country)} className="mt-6 inline-flex rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700">{t('cand.resume.edit')}</Link></div><div className="rounded-xl border border-slate-200 bg-white p-6"><h3 className="font-bold">{t('cand.privacy.title')}</h3><p className="mt-2 text-sm text-slate-600">{t('cand.privacy.description')}</p><button onClick={togglePrivacy} disabled={busy === 'privacy'} className={`mt-5 w-full rounded-lg px-4 py-3 font-semibold ${profile?.site_membership?.is_discoverable ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-700'}`}>{profile?.site_membership?.is_discoverable ? t('cand.privacy.visible') : t('cand.privacy.private')}</button></div></div>}

        {tab === 'profile' && <form onSubmit={saveProfile} className="max-w-2xl rounded-xl border border-slate-200 bg-white p-6"><div className="mb-6 flex items-center gap-3"><BriefcaseBusiness className="h-7 w-7 text-blue-600" /><div><h2 className="text-2xl font-bold">{t('cand.profile.title')}</h2><p className="text-sm text-slate-600">{t('cand.profile.description')}</p></div></div><div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">{t('cand.profile.name')}<input disabled className="mt-1 w-full rounded-lg border bg-slate-50 px-3 py-2" value={profile?.full_name || ''} /></label><label className="text-sm font-medium text-slate-700">{t('cand.profile.email')}<input disabled className="mt-1 w-full rounded-lg border bg-slate-50 px-3 py-2" value={profile?.email || session?.email || ''} /></label><label className="text-sm font-medium text-slate-700 sm:col-span-2">{t('cand.profile.phone')}<input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" value={phone} onChange={event => setPhone(event.target.value)} /></label></div><button disabled={busy === 'profile'} className="mt-6 rounded-lg bg-portal-dark px-5 py-3 font-semibold text-white disabled:opacity-60">{busy === 'profile' ? t('cand.profile.saving') : t('cand.profile.save')}</button></form>}
      </div>
    </section>
  )
}
