'use client'

import Link from '@/components/RegionalLink'
import { Search, UserRoundSearch } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT, useLocale } from '@/i18n/client'

import { companyAuthPath, companyFetch, companyPath, CompanySession } from '@/lib/company-client'
import { CompanyApplication, CompanyJob, Paginated } from '@/lib/company-types'
import { CompanyTalentSearch } from '@/components/company/CompanyTalentSearch'

import { LABELS, NEXT } from '@/lib/company-application-status'

type ApplicationResponse = Paginated<{ applications: CompanyApplication[] }>

export function CompanyCandidates() {
  const t = useT()
  const locale = useLocale()
  const [data, setData] = useState<ApplicationResponse | null>(null)
  const [jobs, setJobs] = useState<CompanyJob[]>([])
  const [status, setStatus] = useState('')
  const [jobId, setJobId] = useState('')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [canManage, setCanManage] = useState(false)

  async function load() {
    const query = new URLSearchParams({ page: String(page), per_page: '20' })
    if (status) query.set('status', status)
    if (jobId) query.set('job_id', jobId)
    const response = await companyFetch<ApplicationResponse>(companyPath('applications', query))
    setData(response)
  }
  useEffect(() => { companyFetch<{ jobs: CompanyJob[] }>(companyPath('jobs', new URLSearchParams({ page: '1', per_page: '100' }))).then(value => setJobs(value.jobs || [])).catch(() => undefined) }, [])
  useEffect(() => { load().catch(reason => setError(reason instanceof Error ? reason.message : t('panel.candidates.loadError'))) }, [page, status, jobId, t])
  useEffect(() => { companyFetch<CompanySession>(companyAuthPath('me')).then(session => setCanManage(Boolean(session.permissions?.manage_candidates))).catch(() => setCanManage(false)) }, [])

  async function transition(application: CompanyApplication, nextStatus: string) {
    if (!nextStatus) return
    const reason = ['rejected', 'withdrawn'].includes(nextStatus) ? window.prompt(t('panel.candidates.reasonPrompt')) : null
    setBusy(application.id); setError(''); setMessage('')
    try {
      const result = await companyFetch<{ message?: string }>(companyPath(`applications/${application.id}`), { method: 'PUT', body: JSON.stringify({ status: nextStatus, reason: reason || undefined }) })
      setMessage(result.message || t('panel.candidates.statusUpdated')); await load()
    } catch (cause) { setError(cause instanceof Error ? cause.message : t('panel.candidates.updateError')) } finally { setBusy(null) }
  }

  return <div className="space-y-8"><div><p className="text-sm font-semibold text-orange-600">{t('panel.candidates.eyebrow')}</p><h2 className="text-3xl font-bold text-slate-950">{t('panel.candidates.title')}</h2><p className="mt-1 text-slate-600">{t('panel.candidates.description')}</p></div>{error && <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}{message && <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-800">{message}</div>}<div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2"><select value={jobId} onChange={event => { setJobId(event.target.value); setPage(1) }} className="rounded-lg border border-slate-300 px-4 py-2.5"><option value="">{t('panel.candidates.allJobs')}</option>{jobs.map(job => <option key={job.id} value={job.id}>{job.title}</option>)}</select><select value={status} onChange={event => { setStatus(event.target.value); setPage(1) }} className="rounded-lg border border-slate-300 px-4 py-2.5"><option value="">{t('panel.candidates.allStatuses')}</option>{Object.entries(LABELS).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></div>{!data ? <p className="py-16 text-center text-slate-600">{t('panel.candidates.loading')}</p> : data.applications.length === 0 ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center"><UserRoundSearch className="mx-auto h-10 w-10 text-slate-400" /><p className="mt-3 text-slate-600">{t('panel.candidates.empty')}</p></div> : <div className="grid gap-4">{data.applications.map(application => { const candidate = application.candidate; const name = candidate?.full_name || [candidate?.first_name, candidate?.last_name].filter(Boolean).join(' ') || t('panel.candidates.candidateFallback', { id: application.candidate_id }); return <article key={application.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between"><div><div className="flex flex-wrap items-center gap-2"><Link href={`/empresa/candidatos/${application.candidate_id}`} className="text-xl font-bold text-slate-950 hover:text-orange-600">{name}</Link><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{LABELS[application.status] ? t(LABELS[application.status]) : application.status}</span></div><p className="mt-1 text-sm text-slate-600">{candidate?.current_title || t('panel.candidates.unknownTitle')} · {candidate?.city || t('panel.candidates.unknownLocation')}{candidate?.state ? `, ${candidate.state}` : ''}</p><p className="mt-3 font-medium text-slate-800">{application.job?.title || t('panel.candidates.jobFallback', { id: application.job_id })}</p><p className="text-xs text-slate-500">{t('panel.candidates.received', { date: application.applied_at ? new Date(application.applied_at).toLocaleDateString(locale) : t('panel.candidates.unknownReceivedDate') })}</p></div><div className="flex min-w-52 flex-col gap-2"><Link href={`/empresa/candidatos/${application.candidate_id}`} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold"><Search className="h-4 w-4" /> {t('panel.candidates.viewProfile')}</Link>{canManage && (NEXT[application.status] || []).length > 0 && <select disabled={busy === application.id} defaultValue="" onChange={event => { void transition(application, event.target.value); event.currentTarget.value = '' }} className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="" disabled>{t('panel.candidates.changeStatus')}</option>{NEXT[application.status].map(value => <option key={value} value={value}>{t(LABELS[value])}</option>)}</select>}</div></div></article> })}</div>}{data && data.pages > 1 && <div className="flex items-center justify-center gap-3"><button disabled={page <= 1} onClick={() => setPage(value => value - 1)} className="rounded-lg border px-4 py-2 disabled:opacity-40">{t('panel.shared.previous')}</button><span className="text-sm text-slate-600">{t('panel.shared.page', { current: data.current_page, total: data.pages })}</span><button disabled={page >= data.pages} onClick={() => setPage(value => value + 1)} className="rounded-lg border px-4 py-2 disabled:opacity-40">{t('panel.shared.next')}</button></div>}<CompanyTalentSearch /></div>
}
