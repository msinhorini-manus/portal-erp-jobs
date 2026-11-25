import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import * as Dialog from '@radix-ui/react-dialog'
import { ClipboardList, Eye, Loader2, Search, ShieldCheck, X } from 'lucide-react'
import { appFetch, getRegionalRuntime } from '@/lib/regional-runtime.js'

const API = '/api/admin/applications'
const STATUSES = ['applied', 'reviewing', 'interview', 'accepted', 'rejected', 'withdrawn']
const PAGE_SIZES = [25, 50, 100]
const EMPTY_FILTERS = { q: '', status: '', date_from: '', date_to: '' }
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50'
const primaryClass = `${buttonClass} border-orange-400 bg-orange-50 text-orange-950 hover:bg-orange-100`
const inputClass = 'mt-1 w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700'
const STATUS_COLORS = {
  applied: 'bg-gray-100 text-gray-800', reviewing: 'bg-blue-50 text-blue-900',
  interview: 'bg-purple-50 text-purple-900', accepted: 'bg-green-50 text-green-900',
  rejected: 'bg-red-50 text-red-900', withdrawn: 'bg-amber-50 text-amber-900',
}

// This client deliberately accepts no body or write options.
async function readAdmin(path, signal) {
  const token = localStorage.getItem('authToken')
  const response = await appFetch(path, {
    method: 'GET', signal, cache: 'no-store',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error('Admin applications request failed'), { status: response.status, code: data?.code })
  if (!data || typeof data !== 'object') throw Object.assign(new Error('Invalid response'), { code: 'invalid_response' })
  return data
}

function listUrl(filters, page, perPage) {
  const params = new URLSearchParams({ page: String(page), per_page: String(perPage), q: filters.q.trim() })
  // The API rejects empty optional status/date values; absence means no filter.
  for (const field of ['status', 'date_from', 'date_to']) {
    if (filters[field]) params.set(field, filters[field])
  }
  return `${API}?${params}`
}

function errorKey(error) {
  if (error?.status === 401 || ['unauthorized', 'session_expired', 'invalid_token'].includes(error?.code)) return 'sessionExpired'
  if (error?.status === 403 || ['forbidden', 'permission_denied', 'applications_forbidden'].includes(error?.code)) return 'forbidden'
  if (['invalid_date', 'invalid_date_from', 'invalid_date_to', 'invalid_date_range'].includes(error?.code)) return 'invalidDates'
  if (['invalid_status', 'invalid_page', 'invalid_per_page', 'invalid_company_id', 'invalid_job_id', 'invalid_filters', 'validation_error'].includes(error?.code) || error?.status === 400 || error?.status === 422) return 'invalidFilters'
  if (error?.status === 404 || ['application_not_found', 'not_found'].includes(error?.code)) return 'notFound'
  if (error?.status === 429) return 'rateLimited'
  if (error?.status >= 500) return 'serverError'
  if (error?.code === 'invalid_response') return 'invalidResponse'
  return 'loadError'
}

function validSite(site) {
  if (!site?.locale || !site?.timezone) return false
  try { new Intl.DateTimeFormat(site.locale, { timeZone: site.timezone }); return true } catch { return false }
}

function formatDate(value, site) {
  // Never guess the user's local timezone or parse a date without its UTC offset.
  if (!value || !/Z$/.test(value) || !validSite(site)) return '—'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '—'
  return new Intl.DateTimeFormat(site.locale, { timeZone: site.timezone, dateStyle: 'short', timeStyle: 'short' }).format(date)
}

function StatusBadge({ status }) {
  const { t } = useTranslation()
  return <span className={`inline-block rounded px-2 py-1 text-xs font-semibold ${STATUS_COLORS[status] || 'bg-gray-100 text-gray-800'}`}>{t(`adminApplications.status.${STATUSES.includes(status) ? status : 'unknown'}`)}</span>
}

function Loading() {
  const { t } = useTranslation()
  return <p role="status" className="flex items-center gap-2 py-8 text-gray-600"><Loader2 size={18} className="animate-spin" aria-hidden="true" />{t('adminApplications.loading')}</p>
}

function ReadError({ error, onRetry }) {
  const { t } = useTranslation()
  return <div role="alert" className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-red-900">
    <p>{t(`adminApplications.errors.${errorKey(error)}`)}</p>
    {onRetry && error?.status !== 401 && <button type="button" className={buttonClass} onClick={onRetry}>{t('adminApplications.retry')}</button>}
  </div>
}

export default function AdminApplicationsContent() {
  const { t } = useTranslation()
  const [permission, setPermission] = useState('loading')
  const [capabilityError, setCapabilityError] = useState(null)
  const [accessAttempt, setAccessAttempt] = useState(0)
  const [draft, setDraft] = useState({ ...EMPTY_FILTERS })
  const [filters, setFilters] = useState({ ...EMPTY_FILTERS })
  const [filterError, setFilterError] = useState(false)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [listAttempt, setListAttempt] = useState(0)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const capabilitySeq = useRef(0)
  const listSeq = useRef(0)
  const returnFocus = useRef(null)
  const heading = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    const seq = ++capabilitySeq.current
    setPermission('loading'); setCapabilityError(null)
    readAdmin('/api/admin/access-capabilities', controller.signal).then(capabilities => {
      if (seq === capabilitySeq.current && !controller.signal.aborted) setPermission(capabilities.can_view_applications === true ? 'allowed' : 'denied')
    }).catch(err => {
      if (seq === capabilitySeq.current && !controller.signal.aborted) { setCapabilityError(err); setPermission('error') }
    })
    return () => { controller.abort(); capabilitySeq.current = seq + 1 }
  }, [accessAttempt])

  useEffect(() => {
    if (permission !== 'allowed') return
    const controller = new AbortController()
    const seq = ++listSeq.current
    setLoading(true); setError(null); setData(null)
    readAdmin(listUrl(filters, page, perPage), controller.signal).then(result => {
      if (seq !== listSeq.current || controller.signal.aborted) return
      if (!Array.isArray(result.items) || !validSite(result.site) || !Number.isInteger(result.page) || result.page < 1 || !Number.isInteger(result.pages) || result.pages < 0 || !Number.isFinite(result.total) || result.total < 0 || !result.status_counts || typeof result.status_counts !== 'object') {
        throw Object.assign(new Error('Invalid list response'), { code: 'invalid_response' })
      }
      const lastPage = Math.max(1, result.pages)
      if (page > lastPage) { setPage(lastPage); return }
      setData(result)
    }).catch(err => {
      if (seq === listSeq.current && !controller.signal.aborted) setError(err)
    }).finally(() => {
      if (seq === listSeq.current && !controller.signal.aborted) setLoading(false)
    })
    return () => { controller.abort(); listSeq.current = seq + 1 }
  }, [permission, filters, page, perPage, listAttempt])

  function submitFilters(event) {
    event.preventDefault()
    if (draft.date_from && draft.date_to && draft.date_from > draft.date_to) { setFilterError(true); return }
    setFilterError(false); setSelectedId(null); setFilters({ ...draft, q: draft.q.trim() }); setPage(1)
  }
  function clearFilters() {
    setDraft({ ...EMPTY_FILTERS }); setFilters({ ...EMPTY_FILTERS }); setFilterError(false); setSelectedId(null); setPage(1)
  }
  function openDetail(id, trigger) {
    returnFocus.current = trigger
    setSelectedId(id)
  }
  const site = data?.site || getRegionalRuntime().site

  return <section className="min-w-0 space-y-6" aria-labelledby="admin-applications-heading">
    <header>
      <h1 id="admin-applications-heading" ref={heading} tabIndex={-1} className="flex items-center gap-2 text-2xl font-bold text-gray-900 sm:text-3xl"><ClipboardList size={26} aria-hidden="true" />{t('adminApplications.title')}</h1>
      <p className="mt-1 text-gray-600">{t('adminApplications.subtitle')}</p>
      {validSite(site) && <p className="mt-2 break-words text-sm text-gray-600">{t('adminApplications.siteTimezone', { site: site.code, timezone: site.timezone })}</p>}
    </header>
    <p className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900"><ShieldCheck size={18} className="shrink-0" aria-hidden="true" />{t('adminApplications.readonly')}</p>
    {permission === 'loading' && <Loading />}
    {permission === 'denied' && <ReadError error={{ status: 403 }} />}
    {permission === 'error' && <ReadError error={capabilityError} onRetry={() => setAccessAttempt(value => value + 1)} />}
    {permission === 'allowed' && <>
      <form onSubmit={submitFilters} className="space-y-4 rounded-lg border bg-white p-4" aria-label={t('adminApplications.filters')}>
        <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className="block min-w-0 text-sm font-medium sm:col-span-2">{t('adminApplications.search')}
            <input id="applications-search" type="search" className={inputClass} value={draft.q} onChange={event => setDraft(value => ({ ...value, q: event.target.value }))} placeholder={t('adminApplications.searchPlaceholder')} />
          </label>
          <label className="block min-w-0 text-sm font-medium">{t('adminApplications.statusFilter')}
            <select id="applications-status" className={inputClass} value={draft.status} onChange={event => setDraft(value => ({ ...value, status: event.target.value }))}>
              <option value="">{t('adminApplications.allStatuses')}</option>
              {STATUSES.map(status => <option key={status} value={status}>{t(`adminApplications.status.${status}`)}</option>)}
            </select>
          </label>
          <label className="block min-w-0 text-sm font-medium">{t('adminApplications.perPage')}
            <select id="applications-per-page" className={inputClass} value={perPage} onChange={event => { setPerPage(Number(event.target.value)); setSelectedId(null); setPage(1) }}>
              {PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
          {['date_from', 'date_to'].map(field => <label key={field} className="block min-w-0 text-sm font-medium">{t(`adminApplications.${field}`)}
            <input id={`applications-${field}`} type="date" className={inputClass} value={draft[field]} aria-invalid={filterError || undefined} aria-describedby="applications-date-help" onChange={event => { setDraft(value => ({ ...value, [field]: event.target.value })); setFilterError(false) }} />
          </label>)}
        </div>
        <p id="applications-date-help" className="text-xs text-gray-600">{t('adminApplications.dateHelp')}</p>
        {filterError && <p role="alert" className="text-sm text-red-900">{t('adminApplications.errors.invalidDates')}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryClass}><Search size={16} aria-hidden="true" />{t('adminApplications.applyFilters')}</button>
          <button type="button" className={buttonClass} onClick={clearFilters}>{t('adminApplications.clearFilters')}</button>
        </div>
      </form>
      {loading && <Loading />}
      {error && <ReadError error={error} onRetry={() => setListAttempt(value => value + 1)} />}
      {!loading && !error && data && <>
        <section aria-label={t('adminApplications.summary')} className="space-y-2">
          <p role="status" className="font-semibold">{t('adminApplications.total', { total: data.total })}</p>
          <p className="text-xs text-gray-600">{t('adminApplications.countsNote')}</p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {STATUSES.map(status => <div key={status} className="rounded-lg border bg-white p-3"><dt className="text-xs text-gray-600">{t(`adminApplications.status.${status}`)}</dt><dd className="mt-1 text-xl font-bold text-gray-900">{data.status_counts[status] ?? 0}</dd></div>)}
          </dl>
        </section>
        {data.items.length === 0 ? <p role="status" className="rounded-lg border bg-white p-6 text-gray-600">{t('adminApplications.empty')}</p> : <>
          <div className="hidden overflow-x-auto rounded-lg border bg-white lg:block">
            <table className="w-full table-fixed text-left text-sm">
              <caption className="sr-only">{t('adminApplications.list')}</caption>
              <thead className="bg-gray-50"><tr>{['candidate', 'job', 'company', 'appliedAt', 'status', 'detail'].map(column => <th key={column} scope="col" className="p-3">{t(`adminApplications.col.${column}`)}</th>)}</tr></thead>
              <tbody>{data.items.map(item => <tr key={item.id} className="border-t">
                <td className="break-words p-3 font-medium">{item.candidate?.name || '—'}</td>
                <td className="break-words p-3">{item.job?.title || '—'}</td>
                <td className="break-words p-3">{item.company?.name || '—'}</td>
                <td className="p-3"><time dateTime={item.applied_at}>{formatDate(item.applied_at, data.site)}</time></td>
                <td className="p-3"><StatusBadge status={item.status} /></td>
                <td className="p-3"><button type="button" className={`${buttonClass} px-2`} aria-label={t('adminApplications.detailFor', { candidate: item.candidate?.name || '—' })} onClick={event => openDetail(item.id, event.currentTarget)}><Eye size={16} className="shrink-0" aria-hidden="true" />{t('adminApplications.detail')}</button></td>
              </tr>)}</tbody>
            </table>
          </div>
          <ul aria-label={t('adminApplications.list')} className="space-y-3 lg:hidden">{data.items.map(item => <li key={item.id} className="min-w-0 space-y-3 rounded-lg border bg-white p-4">
            <p className="break-words font-semibold">{item.candidate?.name || '—'}</p>
            <dl className="space-y-2 text-sm">{[['job', item.job?.title], ['company', item.company?.name], ['appliedAt', formatDate(item.applied_at, data.site)]].map(([field, value]) => <div key={field}><dt className="text-xs text-gray-600">{t(`adminApplications.col.${field}`)}</dt><dd className="break-words">{value || '—'}</dd></div>)}</dl>
            <div className="flex flex-wrap items-center justify-between gap-2"><StatusBadge status={item.status} /><button type="button" className={buttonClass} aria-label={t('adminApplications.detailFor', { candidate: item.candidate?.name || '—' })} onClick={event => openDetail(item.id, event.currentTarget)}><Eye size={16} aria-hidden="true" />{t('adminApplications.detail')}</button></div>
          </li>)}</ul>
        </>}
        <nav aria-label={t('adminApplications.pagination')} className="flex flex-wrap items-center gap-3 text-sm">
          <button type="button" className={buttonClass} disabled={data.page <= 1} onClick={() => { setPage(data.page - 1); setSelectedId(null) }}>{t('adminApplications.prev')}</button>
          <span>{t('adminApplications.pageOf', { page: data.page, pages: Math.max(1, data.pages) })}</span>
          <button type="button" className={buttonClass} disabled={data.page >= Math.max(1, data.pages)} onClick={() => { setPage(data.page + 1); setSelectedId(null) }}>{t('adminApplications.next')}</button>
        </nav>
      </>}
    </>}
    <Dialog.Root open={selectedId !== null} onOpenChange={open => { if (!open) setSelectedId(null) }}>
      {selectedId !== null && <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
        <Dialog.Content onCloseAutoFocus={event => { event.preventDefault(); const target = returnFocus.current?.isConnected ? returnFocus.current : heading.current; target?.focus() }} className="fixed left-1/2 top-1/2 z-[61] max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border bg-white p-5 shadow-xl sm:p-6">
          <Dialog.Title className="pr-10 text-xl font-semibold">{t('adminApplications.detailTitle')}</Dialog.Title>
          <Dialog.Description className="mt-2 pr-6 text-sm text-blue-900">{t('adminApplications.readonly')}</Dialog.Description>
          <Dialog.Close className="absolute right-4 top-4 rounded p-1 text-gray-700 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700" aria-label={t('adminApplications.close')}><X size={20} aria-hidden="true" /></Dialog.Close>
          <ApplicationDetail key={selectedId} id={selectedId} site={site} />
          <Dialog.Close asChild><button type="button" className={`${buttonClass} mt-5`}>{t('adminApplications.close')}</button></Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>}
    </Dialog.Root>
  </section>
}

function ApplicationDetail({ id, site }) {
  const { t } = useTranslation()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const seq = useRef(0)
  useEffect(() => {
    const controller = new AbortController()
    const current = ++seq.current
    setData(null); setError(null)
    readAdmin(`${API}/${encodeURIComponent(id)}`, controller.signal).then(result => {
      if (current !== seq.current || controller.signal.aborted) return
      if (String(result.id) !== String(id) || !Array.isArray(result.history)) throw Object.assign(new Error('Invalid detail response'), { code: 'invalid_response' })
      setData(result)
    }).catch(err => { if (current === seq.current && !controller.signal.aborted) setError(err) })
    return () => { controller.abort(); seq.current = current + 1 }
  }, [id, attempt])
  if (error) return <div className="mt-4"><ReadError error={error} onRetry={() => setAttempt(value => value + 1)} /></div>
  if (!data) return <Loading />
  const roles = ['admin', 'platform_admin', 'site_admin', 'company', 'company_user', 'company_admin', 'company_owner', 'candidate', 'system', 'agent']
  return <div className="mt-5 space-y-5">
    <dl className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">{[
      ['candidate', data.candidate?.name], ['job', data.job?.title], ['company', data.company?.name],
      ['appliedAt', formatDate(data.applied_at, site)], ['updatedAt', formatDate(data.updated_at, site)],
    ].map(([field, value]) => <div key={field}><dt className="text-xs text-gray-600">{t(`adminApplications.col.${field}`)}</dt><dd className="break-words font-medium">{value || '—'}</dd></div>)}
      <div><dt className="text-xs text-gray-600">{t('adminApplications.col.status')}</dt><dd className="mt-1"><StatusBadge status={data.status} /></dd></div>
    </dl>
    <section aria-label={t('adminApplications.history')}>
      <h2 className="font-semibold">{t('adminApplications.history')}</h2>
      {!data.history.length ? <p className="mt-2 text-sm text-gray-600">{t('adminApplications.historyEmpty')}</p> : <ol className="mt-2 divide-y rounded-lg border">{data.history.map(event => <li key={event.id} className="space-y-2 p-3 text-sm">
        <p className="flex flex-wrap items-center gap-2"><span className="sr-only">{t('adminApplications.fromStatus')}</span>{event.from_status ? <StatusBadge status={event.from_status} /> : <span>{t('adminApplications.initialStatus')}</span>}<span aria-hidden="true">→</span><span className="sr-only">{t('adminApplications.toStatus')}</span><StatusBadge status={event.to_status} /></p>
        <p className="break-words text-xs text-gray-600"><time dateTime={event.changed_at}>{formatDate(event.changed_at, site)}</time> · {t('adminApplications.actorRole')}: {t(`adminApplications.roles.${roles.includes(event.actor_role) ? event.actor_role : 'unknown'}`)}</p>
      </li>)}</ol>}
    </section>
  </div>
}
