'use client'

import Link from '@/components/RegionalLink'
import { Edit, Pause, Play, Plus, Search, Trash2, UsersRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT } from '@/i18n/client'

import { companyAuthPath, companyFetch, companyPath, CompanySession, CompanyStatus, statusLabel } from '@/lib/company-client'
import { CompanyJob, Paginated } from '@/lib/company-types'

type JobResponse = Paginated<{ jobs: CompanyJob[] }> & { site_status: CompanyStatus; max_active_jobs: number }

export function CompanyJobs() {
  const t = useT()
  const [data, setData] = useState<JobResponse | null>(null)
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [canManage, setCanManage] = useState(false)

  async function load() {
    const query = new URLSearchParams({ page: String(page), per_page: '20' })
    if (status) query.set('status', status)
    const response = await companyFetch<JobResponse>(companyPath('jobs', query))
    setData(response)
  }
  useEffect(() => { load().catch(reason => setError(reason instanceof Error ? reason.message : t('panel.jobs.loadError'))) }, [page, status, t])
  useEffect(() => { companyFetch<CompanySession>(companyAuthPath('me')).then(session => setCanManage(Boolean(session.permissions?.manage_jobs))).catch(() => setCanManage(false)) }, [])

  function notify(text: string, kind: 'success' | 'error' = 'success') { if (kind === 'success') { setMessage(text); setError('') } else { setError(text); setMessage('') } }
  async function toggle(id: number) {
    setBusy(id)
    try { const result = await companyFetch<{ message?: string }>(companyPath(`jobs/${id}/toggle-status`), { method: 'PATCH', body: '{}' }); notify(result.message || t('panel.jobs.statusUpdated')); await load() }
    catch (reason) { notify(reason instanceof Error ? reason.message : t('panel.jobs.toggleError'), 'error') } finally { setBusy(null) }
  }
  async function remove(id: number, title: string) {
    if (!window.confirm(t('panel.jobs.deleteConfirm', { title }))) return
    setBusy(id)
    try { const result = await companyFetch<{ message?: string }>(companyPath(`jobs/${id}`), { method: 'DELETE', body: '{}' }); notify(result.message || t('panel.jobs.deleted')); await load() }
    catch (reason) { notify(reason instanceof Error ? reason.message : t('panel.jobs.deleteError'), 'error') } finally { setBusy(null) }
  }

  const jobs = (data?.jobs || []).filter(job => job.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  const approved = data?.site_status === 'approved'
  return <div className="space-y-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-semibold text-orange-600">{t('panel.jobs.eyebrow')}</p><h2 className="text-3xl font-bold text-slate-950">{t('panel.jobs.title')}</h2><p className="mt-1 text-slate-600">{t('panel.jobs.summary', { total: data?.total ?? '—', limit: data?.max_active_jobs ?? '—' })}</p></div>{approved && canManage ? <Link href="/empresa/vagas/nova" className="inline-flex items-center justify-center gap-2 rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white"><Plus className="h-4 w-4" /> {t('panel.jobs.new')}</Link> : !approved ? <span className="rounded-lg bg-amber-100 px-4 py-3 text-sm font-semibold text-amber-800">{t('panel.jobs.publicationBlocked', { status: statusLabel(data?.site_status, t) })}</span> : <span className="rounded-lg bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-700">{t('panel.jobs.readOnly')}</span>}</div>{error && <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}{message && <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-800">{message}</div>}<div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-[1fr_auto]"><label className="relative"><Search className="absolute left-3 top-3 h-5 w-5 text-slate-400" /><input value={search} onChange={event => setSearch(event.target.value)} className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-3" placeholder={t('panel.jobs.searchPlaceholder')} /></label><select value={status} onChange={event => { setStatus(event.target.value); setPage(1) }} className="rounded-lg border border-slate-300 px-4 py-2.5"><option value="">{t('panel.jobs.allStatuses')}</option><option value="active">{t('panel.jobs.activeFilter')}</option><option value="paused">{t('panel.jobs.pausedFilter')}</option></select></div><div className="space-y-4">{!data ? <p className="py-16 text-center text-slate-600">{t('panel.jobs.loading')}</p> : jobs.length === 0 ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-slate-600">{t('panel.jobs.empty')}</div> : jobs.map(job => <article key={job.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-xl font-bold text-slate-950">{job.title}</h3><span className={`rounded-full px-3 py-1 text-xs font-semibold ${job.is_active ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{job.is_active ? t('panel.shared.active') : t('panel.shared.paused')}</span></div><p className="mt-2 text-sm text-slate-600">{job.area || t('panel.jobs.unknownArea')} · {job.location || [job.city, job.state].filter(Boolean).join(', ') || t('panel.jobs.unknownLocation')} · {job.salary || t('panel.jobs.unknownSalary')}</p><p className="mt-2 flex items-center gap-2 text-sm font-medium text-slate-700"><UsersRound className="h-4 w-4 text-orange-500" /> {t('panel.shared.applicationCount', { count: job.applications_count || 0 })}</p></div>{canManage && <div className="flex flex-wrap gap-2"><Link href={`/empresa/vagas/${job.id}/editar`} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"><Edit className="h-4 w-4" /> {t('panel.jobs.edit')}</Link><button disabled={busy === job.id || !approved} onClick={() => toggle(job.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50">{job.is_active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{job.is_active ? t('panel.jobs.pause') : t('panel.jobs.activate')}</button><button disabled={busy === job.id || !approved} onClick={() => remove(job.id, job.title)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 disabled:opacity-50"><Trash2 className="h-4 w-4" /> {t('panel.jobs.delete')}</button></div>}</div></article>)}</div>{data && data.pages > 1 && <div className="flex items-center justify-center gap-3"><button disabled={page <= 1} onClick={() => setPage(value => value - 1)} className="rounded-lg border px-4 py-2 disabled:opacity-40">{t('panel.shared.previous')}</button><span className="text-sm text-slate-600">{t('panel.shared.page', { current: data.current_page, total: data.pages })}</span><button disabled={page >= data.pages} onClick={() => setPage(value => value + 1)} className="rounded-lg border px-4 py-2 disabled:opacity-40">{t('panel.shared.next')}</button></div>}</div>
}
