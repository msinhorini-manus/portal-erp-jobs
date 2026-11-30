'use client'

import Link from '@/components/RegionalLink'
import { BriefcaseBusiness, CirclePause, Gauge, Plus, UserRoundCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT, useLocale } from '@/i18n/client'

import { companyFetch, companyPath, CompanyStatus, statusLabel } from '@/lib/company-client'

type Stats = { total_jobs: number; active_jobs: number; paused_jobs: number; total_applications: number; conversion_rate: number; company_name: string; site_status: CompanyStatus; max_active_jobs: number }
type Job = { id: number; title: string; is_active: boolean; applications_count?: number; created_at?: string }

export function CompanyDashboard() {
  const t = useT()
  const locale = useLocale()
  const [stats, setStats] = useState<Stats | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([
      companyFetch<Stats>(companyPath('dashboard')),
      companyFetch<{ jobs: Job[] }>(companyPath('jobs', new URLSearchParams({ page: '1', per_page: '5' }))),
    ]).then(([metrics, list]) => { setStats(metrics); setJobs(list.jobs || []) }).catch(reason => setError(reason instanceof Error ? reason.message : t('panel.dashboard.loadError'))).finally(() => setLoading(false))
  }, [t])

  if (loading) return <p className="py-16 text-center text-slate-600">{t('panel.dashboard.loading')}</p>
  if (error) return <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-700">{error}</div>
  const approved = stats?.site_status === 'approved'
  const cards = [
    { label: t('panel.dashboard.card.totalJobs'), value: stats?.total_jobs || 0, icon: BriefcaseBusiness, color: 'text-blue-600' },
    { label: t('panel.dashboard.card.activeJobs'), value: `${stats?.active_jobs || 0}/${stats?.max_active_jobs || 0}`, icon: Gauge, color: 'text-green-600' },
    { label: t('panel.dashboard.card.pausedJobs'), value: stats?.paused_jobs || 0, icon: CirclePause, color: 'text-amber-600' },
    { label: t('panel.dashboard.card.applications'), value: stats?.total_applications || 0, icon: UserRoundCheck, color: 'text-purple-600' },
  ]
  return <div className="space-y-7"><div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-semibold text-orange-600">{t('panel.dashboard.eyebrow')}</p><h2 className="text-3xl font-bold text-slate-950">{stats?.company_name || t('panel.dashboard.companyFallback')}</h2><p className="mt-1 text-slate-600">{t('panel.dashboard.description')}</p></div>{approved ? <Link href="/empresa/vagas/nova" className="inline-flex items-center justify-center gap-2 rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white hover:bg-orange-600"><Plus className="h-4 w-4" /> {t('panel.dashboard.publish')}</Link> : <span className="rounded-lg bg-slate-200 px-5 py-3 text-sm font-semibold text-slate-600">{t('panel.dashboard.unavailable')}</span>}</div><div className={`rounded-xl border p-4 ${approved ? 'border-green-200 bg-green-50 text-green-800' : stats?.site_status === 'pending' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-red-200 bg-red-50 text-red-800'}`}><strong>{t('panel.dashboard.siteStatus', { status: statusLabel(stats?.site_status, t) })}</strong> {approved ? t('panel.dashboard.approvedHint') : t('panel.dashboard.approvalHint')}</div><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{cards.map(card => <article key={card.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm font-medium text-slate-600">{card.label}</p><card.icon className={`h-6 w-6 ${card.color}`} /></div><p className="mt-3 text-3xl font-bold text-slate-950">{card.value}</p></article>)}</div><div className="rounded-xl border border-slate-200 bg-white p-6"><div className="mb-5 flex items-center justify-between"><div><h3 className="text-xl font-bold">{t('panel.dashboard.recentJobs')}</h3><p className="text-sm text-slate-600">{t('panel.dashboard.viewsNote')}</p></div><Link href="/empresa/vagas" className="text-sm font-semibold text-orange-600 hover:underline">{t('panel.dashboard.viewAll')}</Link></div>{jobs.length === 0 ? <p className="rounded-lg bg-slate-50 p-8 text-center text-slate-600">{t('panel.dashboard.empty')}</p> : <div className="divide-y divide-slate-100">{jobs.map(job => <div key={job.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"><div><Link href={`/empresa/vagas/${job.id}/editar`} className="font-bold text-slate-900 hover:text-orange-600">{job.title}</Link><p className="text-sm text-slate-500">{job.created_at ? new Date(job.created_at).toLocaleDateString(locale) : t('panel.dashboard.unknownDate')} · {t('panel.shared.applicationCount', { count: job.applications_count || 0 })}</p></div><span className={`self-start rounded-full px-3 py-1 text-xs font-semibold ${job.is_active ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>{job.is_active ? t('panel.shared.active') : t('panel.shared.paused')}</span></div>)}</div>}</div></div>
}
