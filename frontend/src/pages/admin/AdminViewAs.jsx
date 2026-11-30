import '@/i18n.js'
import { createElement, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Building2, Briefcase, FileCheck2, ShieldCheck, Users } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { appFetch } from '@/lib/regional-runtime.js'

const button = 'rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-600 disabled:opacity-50'

export default function AdminViewAs({ kind }) {
  const { id } = useParams()
  const { t, i18n } = useTranslation()
  const tr = key => t(`adminViewAs.${key}`)
  const [data, setData] = useState(null)
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const company = kind === 'company'
  const collection = company ? 'companies' : 'candidates'
  const back = company ? '/admin/empresas' : '/admin/candidatos'
  useEffect(() => { setPage(1) }, [kind, id])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError(''); setData(null)
    async function get(path) {
      const response = await appFetch(path, {
        method: 'GET', signal: controller.signal, cache: 'no-store',
        headers: { Authorization: `Bearer ${localStorage.getItem('authToken')}` },
      })
      if (!response.ok) throw Object.assign(new Error('View unavailable'), { status: response.status })
      return response.json()
    }
    async function load() {
      try {
        const capabilities = await get('/api/admin/access-capabilities')
        if (!capabilities.can_view_accounts_as) throw Object.assign(new Error('View denied'), { status: 403 })
        const payload = await get(`/api/admin/${collection}/${id}/view?page=${page}&per_page=20`)
        if (!controller.signal.aborted) setData(payload)
      } catch (e) {
        if (!controller.signal.aborted) setError(e.status === 403 ? 'forbidden' : e.status === 404 ? 'notFound' : e.status === 401 ? 'unauthorized' : 'error')
      } finally { if (!controller.signal.aborted) setLoading(false) }
    }
    load()
    return () => controller.abort()
  }, [collection, id, page, retry])
  const date = value => {
    if (!value) return '—'
    try { return new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'short', timeZone: data.site.timezone }).format(new Date(value)) }
    catch { return '—' }
  }
  const status = value => t(`adminViewAs.statuses.${value}`, { defaultValue: value || '—' })
  const profile = data && (company ? data.company : data.candidate)
  const listing = data && (company ? data.jobs : data.applications)
  const statCards = data && (company ? [
    ['jobs', data.summary.total_jobs, Briefcase], ['applications', data.summary.total_applications, Users], ['jobLimit', profile.max_active_jobs, Building2],
  ] : [['applications', listing.total, Briefcase], ['hasResume', tr(data.resume_status.has_resume ? 'yes' : 'no'), FileCheck2]])
  const location = profile && [profile.city, profile.state].filter(Boolean).join(' / ')
  return <div className="min-h-screen min-w-0 bg-gray-50 text-gray-900" data-testid="admin-view-as">
    <header className="fixed inset-x-0 top-0 z-50 border-b border-amber-300 bg-[#1F3B47] px-4 py-3 text-white shadow-md">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <p className="flex min-w-0 flex-1 items-start gap-2 text-sm font-medium sm:text-base"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#F7941D]" aria-hidden="true" /><span>{tr('banner')}</span></p>
        <Link to={back} className="shrink-0 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-[#1F3B47] focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500">{tr('back')}</Link>
      </div>
    </header>
    <main className="mx-auto max-w-6xl space-y-6 px-4 pb-10 pt-36 sm:px-6 sm:pt-28" aria-busy={loading}>
      <div><p className="mb-2 text-sm font-semibold uppercase tracking-wide text-orange-700">Portal ERP Jobs · {tr(company ? 'companyView' : 'candidateView')}</p><h1 className="break-words text-2xl font-bold text-[#1F3B47] sm:text-3xl">{profile?.name || tr(company ? 'companyView' : 'candidateView')}</h1><p className="mt-2 text-sm text-gray-600">{tr('privacy')}</p></div>
      {loading && <p role="status" className="rounded-xl border bg-white p-6">{tr('loading')}</p>}
      {error && <div role="alert" className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-5 text-red-900"><p>{tr(error)}</p>{error === 'error' && <button type="button" className={button} onClick={() => setRetry(retry + 1)}>{tr('retry')}</button>}</div>}
      {data && <>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{statCards.map(([label, value, icon]) => <Card key={label} className="min-w-0 bg-white"><CardContent className="flex items-center gap-4"><div className="rounded-lg bg-orange-50 p-3 text-orange-700">{createElement(icon, { className: 'h-6 w-6', 'aria-hidden': true })}</div><div><p className="text-sm text-gray-500">{tr(label)}</p><p className="text-2xl font-bold text-[#1F3B47]">{value}</p></div></CardContent></Card>)}</div>
        <Card className="min-w-0 bg-white"><CardHeader><CardTitle><h2 className="text-lg">{tr('profile')}</h2></CardTitle></CardHeader><CardContent className="space-y-5 break-words">
          {company && profile.logo_url && <img src={profile.logo_url} alt={profile.name} className="h-16 max-w-full object-contain" referrerPolicy="no-referrer" />}
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {[[tr('location'), location || tr('notProvided')], ...(company ? [
              [tr('membership'), tr(profile.is_member ? 'member' : 'notMember')], [tr('approval'), status(profile.site_status)], [tr('approvedAt'), date(profile.approved_at)],
            ] : [[tr('email'), profile.email_masked || '—'], [tr('currentTitle'), profile.current_title || tr('notProvided')], [tr('seniority'), profile.seniority_level || tr('notStored')], [tr('modality'), profile.preferred_work_modality || tr('notStored')]])].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-gray-500">{label}</dt><dd className="mt-1 font-medium">{value}</dd></div>)}
          </dl>
          <div><h3 className="mb-1 text-sm font-semibold">{tr(company ? 'description' : 'summary')}</h3><p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{(company ? profile.description : profile.professional_summary) || tr('notProvided')}</p></div>
          {company ? profile.website && <p className="text-sm"><span className="font-semibold">{tr('website')}: </span><a href={profile.website} target="_blank" rel="noopener noreferrer" className="break-all text-blue-700 underline">{profile.website}</a></p> : <>
            <div><h3 className="mb-2 text-sm font-semibold">{tr('technologies')}</h3><div className="flex flex-wrap gap-2">{profile.technologies.map(item => <span key={item.name} className="rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-900">{item.name}</span>)}{!profile.technologies.length && <p className="text-sm text-gray-500">{tr('notProvided')}</p>}</div></div>
            <div><h3 className="mb-2 text-sm font-semibold">{tr('links')}</h3><div className="flex flex-wrap gap-4">{Object.entries(profile.professional_links).filter(([, url]) => url).map(([name, url]) => <a key={name} href={url} target="_blank" rel="noopener noreferrer" className="text-sm capitalize text-blue-700 underline">{name}</a>)}{!Object.values(profile.professional_links).some(Boolean) && <p className="text-sm text-gray-500">{tr('notProvided')}</p>}</div></div>
            <div className="rounded-lg bg-gray-50 p-4 text-sm"><h3 className="font-semibold">{tr('resumeStatus')}</h3><p className="mt-1">{tr('hasResume')}: {tr(data.resume_status.has_resume ? 'yes' : 'no')}</p><p>{tr('profileUpdated')}: {date(data.resume_status.updated_at)}</p><p className="mt-2 text-gray-500">{tr('resumeHelp')}</p></div>
          </>}
        </CardContent></Card>
        {company && <Card className="min-w-0 bg-white"><CardHeader><CardTitle><h2 className="text-lg">{tr('jobSummary')}</h2></CardTitle></CardHeader><CardContent><div className="flex flex-wrap gap-2">{Object.entries(data.summary.job_status_counts).map(([key, count]) => <span key={key} className="rounded-lg border bg-gray-50 px-3 py-2 text-sm">{status(key)}: <strong>{count}</strong></span>)}</div><p className="mt-3 text-xs text-gray-500">{tr('totalsHelp')}</p></CardContent></Card>}
        <Card className="min-w-0 bg-white"><CardHeader><CardTitle><h2 className="text-lg">{tr(company ? 'jobs' : 'applications')}</h2></CardTitle></CardHeader><CardContent className="space-y-4">
          {!listing.items.length && <p className="text-sm text-gray-500">{tr('empty')}</p>}
          {listing.items.map(item => <article key={item.id} className="min-w-0 space-y-2 break-words rounded-lg border p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-[#1F3B47]">{company ? item.title : item.job.title}</h3><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-900">{status(item.status)}</span></div>
            {!company && <p className="text-sm text-gray-600">{item.company.name}</p>}
            <p className="text-xs text-gray-500">{tr(company ? 'createdAt' : 'appliedAt')}: {date(company ? item.created_at : item.applied_at)}</p>
            {company && <><p className="text-xs text-gray-500">{tr('updatedAt')}: {date(item.updated_at)} · {tr('expiresAt')}: {date(item.expires_at)}</p><p className="text-sm font-medium">{tr('applications')}: {item.applications_count}</p><div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">{Object.entries(item.application_status_counts).map(([key, count]) => <span key={key}>{status(key)}: {count}</span>)}</div></>}
          </article>)}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm"><p>{t('adminViewAs.pagination', { page: listing.current_page, pages: Math.max(1, listing.pages), total: listing.total })}</p><div className="flex gap-2"><button type="button" className={button} disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>{tr('previous')}</button><button type="button" className={button} disabled={page >= listing.pages || loading} onClick={() => setPage(page + 1)}>{tr('next')}</button></div></div>
        </CardContent></Card>
        {company && <div className="grid min-w-0 gap-6 lg:grid-cols-2"><Card className="min-w-0 bg-white"><CardHeader><CardTitle><h2 className="text-lg">{tr('team')}</h2></CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-xs text-gray-500">{tr('teamHelp')}</p>{!data.team.length && <p className="text-sm text-gray-500">{tr('emptyTeam')}</p>}{data.team.map(member => <div key={member.id} className="break-words rounded-lg border p-3 text-sm"><p className="font-semibold">{member.name}</p><p>{t(`adminViewAs.roles.${member.role}`)}{member.position && ` · ${member.position}`}</p>{!member.invitation_accepted && <p className="text-amber-800">{tr('awaitingAcceptance')}</p>}</div>)}</CardContent></Card>
          <Card className="min-w-0 bg-white"><CardHeader><CardTitle><h2 className="text-lg">{tr('invitations')}</h2></CardTitle></CardHeader><CardContent className="space-y-3">{!data.pending_invitations.length && <p className="text-sm text-gray-500">{tr('emptyInvitations')}</p>}{data.pending_invitations.map(invite => <div key={invite.id} className="break-words rounded-lg border p-3 text-sm"><p className="font-semibold">{invite.name}</p><p className="break-all text-gray-600">{invite.email_masked}</p><p>{t(`adminViewAs.roles.${invite.role}`)}{invite.position && ` · ${invite.position}`}</p><p className="mt-1 text-xs text-gray-500">{tr('expiresAt')}: {date(invite.expires_at)}</p></div>)}</CardContent></Card></div>}
      </>}
    </main>
  </div>
}
