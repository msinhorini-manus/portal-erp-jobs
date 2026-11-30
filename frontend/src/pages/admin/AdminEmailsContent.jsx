import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import '@/i18n.js'
import { AlertTriangle, CheckCircle2, Eye, History, Loader2, Mail, Send, ToggleLeft, UserX } from 'lucide-react'
import { appFetch, getRegionalRuntime } from '@/lib/regional-runtime.js'

const API = '/api/admin/emails'
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50'
const primaryClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#F7941D] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50'
const inputClass = 'w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700'
// Keep editor-only copy local: PT/EN/ES content/UI remain supported without touching shared locale files.
const EDITOR_COPY = {
  pt: { conflict: 'O modelo mudou no servidor. Seu texto local foi preservado; compare antes de descartar ou recarregar.', server: 'Conteúdo atual no servidor', reload: 'Descartar texto local e recarregar', discard: 'Descartar as alterações locais e carregar o conteúdo atual?', unsaved: 'Há alterações locais não salvas.', revision: 'Revisão' },
  en: { conflict: 'The server template changed. Your local text was preserved; compare before discarding or reloading.', server: 'Current server content', reload: 'Discard local text and reload', discard: 'Discard local changes and load the current content?', unsaved: 'There are unsaved local changes.', revision: 'Revision' },
  es: { conflict: 'La plantilla cambió en el servidor. Tu texto local se conservó; compara antes de descartar o recargar.', server: 'Contenido actual del servidor', reload: 'Descartar texto local y recargar', discard: '¿Descartar los cambios locales y cargar el contenido actual?', unsaved: 'Hay cambios locales sin guardar.', revision: 'Revisión' },
}
const STATUS_COLORS = {
  accepted: 'bg-green-50 text-green-900', pending: 'bg-gray-100 text-gray-700', failed: 'bg-red-50 text-red-900',
  processing: 'bg-blue-50 text-blue-900', skipped: 'bg-gray-100 text-gray-700',
  unknown: 'bg-amber-50 text-amber-900', no_recipient: 'bg-amber-50 text-amber-900', no_template: 'bg-amber-50 text-amber-900',
}

function formatSiteDate(value) {
  const site = getRegionalRuntime().site
  if (!value || !/Z$/.test(value) || !site?.locale || !site?.timezone) return '—'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '—'
  try {
    return new Intl.DateTimeFormat(site.locale, { timeZone: site.timezone, dateStyle: 'short', timeStyle: 'short' }).format(date)
  } catch { return '—' }
}

async function api(path, options = {}) {
  const response = await appFetch(`${API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${localStorage.getItem('authToken')}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    cache: 'no-store',
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(data.error || String(response.status))
    error.status = response.status
    error.code = data.code
    error.problems = data.problems
    error.template = data.template
    throw error
  }
  return data
}

export default function AdminEmailsContent() {
  const { t } = useTranslation()
  const [tab, setTab] = useState('templates')
  const [catalog, setCatalog] = useState(null)
  const [error, setError] = useState(null)

  const loadCatalog = useCallback(async () => {
    try { setCatalog(await api('/catalog')); setError(null) } catch (err) { setError(err) }
  }, [])
  useEffect(() => { loadCatalog() }, [loadCatalog])

  if (error) {
    return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900">{error.status === 403 ? t('adminEmails.forbidden') : t('adminEmails.loadError')}</div>
  }
  if (!catalog) {
    return <div className="flex items-center gap-2 py-12 text-gray-600" role="status"><Loader2 className="animate-spin" size={18} aria-hidden="true" />{t('adminEmails.loading')}</div>
  }
  const tabs = [
    ['templates', t('adminEmails.tabs.templates'), Mail],
    ['rules', t('adminEmails.tabs.rules'), ToggleLeft],
    ['history', t('adminEmails.tabs.history'), History],
    ['norecipient', t('adminEmails.tabs.noRecipient'), UserX],
  ]
  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">{t('adminEmails.title')}</h1>
        <p className="text-gray-600">{t('adminEmails.subtitle', { site: catalog.site })}</p>
      </div>
      {!catalog.site_allowed && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t('adminEmails.siteNotAllowed')}</span>
        </div>
      )}
      {!catalog.master_switch && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{t('adminEmails.masterOff')}</span>
        </div>
      )}
      <div role="tablist" aria-label={t('adminEmails.title')} className="flex flex-wrap gap-2 border-b">
        {tabs.map(([id, label, icon]) => {
          const Icon = icon
          return (
          <button key={id} role="tab" id={`email-tab-${id}`} aria-selected={tab === id} aria-controls={`email-panel-${id}`}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 ${tab === id ? 'border-[#F7941D] text-gray-900' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>
            <Icon size={16} aria-hidden="true" />{label}
          </button>
          )
        })}
      </div>
      <div role="tabpanel" id={`email-panel-${tab}`} aria-labelledby={`email-tab-${tab}`}>
        <div hidden={tab !== 'templates'}><TemplatesTab catalog={catalog} /></div>
        {tab === 'rules' && <RulesTab catalog={catalog} onChanged={loadCatalog} />}
        {tab === 'history' && <HistoryTab />}
        {tab === 'norecipient' && <NoRecipientTab />}
      </div>
    </div>
  )
}

function ProblemList({ problems }) {
  const { t } = useTranslation()
  if (!problems?.length) return null
  return (
    <ul role="alert" className="list-disc space-y-1 rounded-lg border border-red-200 bg-red-50 p-3 pl-7 text-sm text-red-900">
      {problems.map((p, i) => <li key={i}>{t(`adminEmails.problems.${p.code}`, { defaultValue: p.code })} ({p.field}{p.variable ? `: ${p.variable}` : ''})</li>)}
    </ul>
  )
}

function TemplatesTab({ catalog }) {
  const { t, i18n } = useTranslation()
  const copy = EDITOR_COPY[(i18n.resolvedLanguage || i18n.language || 'pt').split('-')[0]] || EDITOR_COPY.pt
  const event = catalog.events[0]
  const [locale, setLocale] = useState(catalog.default_locale)
  const [templates, setTemplates] = useState([])
  const [form, setForm] = useState({ subject: '', html_body: '', text_body: '' })
  const [preview, setPreview] = useState(null)
  const [versions, setVersions] = useState([])
  const [problems, setProblems] = useState([])
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [conflict, setConflict] = useState(null)
  const [savedForm, setSavedForm] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const running = useRef(false)
  const editorIdentity = useRef(null)

  const current = useMemo(() => templates.find(item => item.event_key === event.event_key && item.locale === locale), [templates, event, locale])

  const reload = useCallback(async (resetEditor = false) => {
    const data = await api('/templates')
    if (resetEditor) editorIdentity.current = null
    setTemplates(data.templates)
    setLoaded(true)
    return data.templates
  }, [])
  useEffect(() => { reload().catch(err => setNotice(err.message)) }, [reload])
  useEffect(() => {
    if (!loaded) return
    const identity = `${event.event_key}/${locale}`
    if (editorIdentity.current === identity) return
    editorIdentity.current = identity
    const source = current?.draft || current?.published || event.defaults?.[locale] || { subject: '', html_body: '', text_body: '' }
    const fields = { subject: source.subject || '', html_body: source.html_body || '', text_body: source.text_body || '' }
    setForm(fields); setSavedForm(fields)
    setPreview(null); setProblems([]); setNotice(''); setConfirmPublish(false); setConflict(null)
  }, [current, locale, event, loaded])
  useEffect(() => {
    let cancelled = false
    if (current) api(`/templates/${current.id}/versions`).then(d => { if (!cancelled) setVersions(d.versions) }).catch(() => { if (!cancelled) setVersions([]) })
    else setVersions([])
    return () => { cancelled = true }
  }, [current])

  const caps = catalog.capabilities || {}
  const dirty = savedForm && Object.keys(form).some(key => form[key] !== savedForm[key])
  useEffect(() => {
    const warn = e => { if (dirty) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const put = () => api(`/templates/${event.event_key}/${locale}`, { method: 'PUT', body: JSON.stringify({ ...form, expected_revision: current?.revision ?? 0 }) })
  function acceptTemplate(template) {
    const source = template.draft || template.published
    const fields = { subject: source?.subject || '', html_body: source?.html_body || '', text_body: source?.text_body || '' }
    setForm(fields); setSavedForm(fields); setPreview(null)
    setTemplates(items => [...items.filter(item => item.id !== template.id), template])
  }
  async function run(action) {
    if (running.current || !loaded || conflict) return
    running.current = true
    setBusy(true); setProblems([]); setNotice('')
    try { await action() } catch (err) {
      if (err.problems) setProblems(err.problems)
      if (err.code === 'revision_conflict') {
        // Do not reload or advance the local revision: either would silently erase/rebase local work.
        setConflict({ template: err.template || null }); setPreview(null); setConfirmPublish(false)
        setNotice(copy.conflict)
      }
      else setNotice(err.problems ? t('adminEmails.invalidContent') : err.message)
    } finally { running.current = false; setBusy(false) }
  }
  async function discardAndReload() {
    if (running.current || !window.confirm(copy.discard)) return
    running.current = true; setBusy(true)
    try { await reload(true); setConflict(null) } catch (err) { setNotice(err.message) }
    finally { running.current = false; setBusy(false) }
  }
  const saveDraft = () => run(async () => {
    const data = await put()
    acceptTemplate(data.template)
    setNotice(t('adminEmails.draftSaved', { version: data.template?.draft?.version_no ?? '' }))
  })
  const showPreview = () => run(async () => {
    // Editable preview always persists the current fields, even when a draft already exists.
    // A reader has no PUT permission and must only preview persisted content.
    const saved = caps.edit ? (await put()).template : current
    if (!saved) return
    if (caps.edit) acceptTemplate(saved)
    setPreview(await api(`/templates/${saved.id}/preview`, { method: 'POST', body: JSON.stringify({ expected_revision: saved.revision }) }))
  })
  const publish = () => run(async () => {
    const saved = caps.edit ? await put() : { template: current }
    // Adopt a successful save even if the following publish conflicts or fails.
    if (caps.edit) acceptTemplate(saved.template)
    const draftId = saved.template?.draft?.id
    if (!draftId) throw new Error(t('adminEmails.nothingToPublish'))
    const data = await api(`/templates/${saved.template.id}/publish`, { method: 'POST', body: JSON.stringify({ version_id: draftId, expected_revision: saved.template.revision }) })
    acceptTemplate(data.template)
    setConfirmPublish(false)
    setNotice(t('adminEmails.published'))
  })
  const isDefault = locale === catalog.default_locale

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">{t('adminEmails.event.application_created_company.name')}</h2>
        <p className="text-sm text-gray-600">{t('adminEmails.event.application_created_company.description')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('adminEmails.language')}>
        {catalog.locales.map(code => {
          const tpl = templates.find(item => item.locale === code)
          const state = tpl?.published ? t('adminEmails.state.published') : tpl?.draft ? t('adminEmails.state.draft') : t('adminEmails.state.empty')
          return (
            <button key={code} disabled={busy || !loaded} aria-pressed={locale === code} onClick={() => { if (code === locale || ((dirty || conflict) && !window.confirm(copy.discard))) return; setLocale(code) }}
              className={`${buttonClass} ${locale === code ? 'border-[#F7941D] bg-orange-50' : ''}`}>
              {code}{code === catalog.default_locale ? ` · ${t('adminEmails.siteDefault')}` : ''} <span className="text-xs font-normal text-gray-600">({state})</span>
            </button>
          )
        })}
      </div>
      <div className="rounded-lg border bg-gray-50 p-3 text-sm">
        <p className="font-semibold">{t('adminEmails.variables')}</p>
        <p className="mt-1 flex flex-wrap gap-2">{event.variables.map(v => <code key={v} className="rounded bg-white px-2 py-0.5 border">{`{{${v}}}`}</code>)}</p>
        <p className="mt-2 text-gray-600">{t('adminEmails.recipientNote')}</p>
      </div>
      {!current && <p className="text-sm text-gray-600">{t('adminEmails.suggested')}</p>}
      <div className="space-y-3">
        <label className="block text-sm font-medium">{t('adminEmails.subject')}
          <input className={inputClass} readOnly={!caps.edit} disabled={busy || !loaded} value={form.subject} maxLength={200} onChange={e => { setForm({ ...form, subject: e.target.value }); setPreview(null) }} />
        </label>
        <label className="block text-sm font-medium">{t('adminEmails.htmlBody')}
          <textarea className={`${inputClass} font-mono`} rows={8} readOnly={!caps.edit} disabled={busy || !loaded} value={form.html_body} onChange={e => { setForm({ ...form, html_body: e.target.value }); setPreview(null) }} />
        </label>
        <label className="block text-sm font-medium">{t('adminEmails.textBody')}
          <textarea className={`${inputClass} font-mono`} rows={4} readOnly={!caps.edit} disabled={busy || !loaded} value={form.text_body} onChange={e => { setForm({ ...form, text_body: e.target.value }); setPreview(null) }} />
        </label>
      </div>
      {dirty && <p role="status" className="text-sm text-amber-900">{copy.unsaved}</p>}
      <ProblemList problems={problems} />
      {notice && <p role="status" className="text-sm font-medium text-gray-800">{notice}</p>}
      {conflict && (
        <section role="alert" className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
          <p>{copy.conflict}</p>
          {conflict.template && <details>
            <summary className="cursor-pointer font-semibold">{copy.server} · {copy.revision} {conflict.template.revision}</summary>
            {['subject', 'html_body', 'text_body'].map(field => <pre key={field} className="mt-2 whitespace-pre-wrap break-words rounded border bg-white p-2 text-sm">{(conflict.template.draft || conflict.template.published)?.[field] || ''}</pre>)}
          </details>}
          <button className={buttonClass} disabled={busy} onClick={discardAndReload}>{copy.reload}</button>
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        {caps.edit && <button className={buttonClass} disabled={busy || !loaded || !!conflict} onClick={saveDraft}>{t('adminEmails.saveDraft')}</button>}
        <button className={buttonClass} disabled={busy || !loaded || !!conflict || (!caps.edit && !current)} onClick={showPreview}><Eye size={16} aria-hidden="true" />{t('adminEmails.preview')}</button>
        {caps.publish && !confirmPublish && <button className={primaryClass} disabled={busy || !loaded || !!conflict} onClick={() => setConfirmPublish(true)}><Send size={16} aria-hidden="true" />{t('adminEmails.publish')}</button>}
      </div>
      {confirmPublish && (
        <div role="alertdialog" aria-label={t('adminEmails.publish')} className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="font-semibold">{t('adminEmails.publishConfirmTitle', { locale })}</p>
          <p className="mt-1">{t('adminEmails.publishConfirmBody')}</p>
          {!isDefault && <p className="mt-1">{t('adminEmails.publishNonDefault')}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={primaryClass} disabled={busy} onClick={publish}>{t('adminEmails.confirmPublish')}</button>
            <button className={buttonClass} disabled={busy} onClick={() => setConfirmPublish(false)}>{t('adminEmails.cancel')}</button>
          </div>
        </div>
      )}
      {preview && (
        <section aria-label={t('adminEmails.preview')} className="rounded-lg border p-4">
          <p className="mb-2 rounded bg-blue-50 p-2 text-sm text-blue-900">{t('adminEmails.previewNotice')}</p>
          <p className="text-sm text-gray-600">{t('adminEmails.subject')}</p>
          <p className="mb-3 font-semibold">{preview.subject}</p>
          <iframe title={t('adminEmails.preview')} sandbox="" srcDoc={preview.html} className="h-56 w-full rounded border bg-white" />
          <p className="mt-3 whitespace-pre-wrap text-sm text-gray-700">{preview.text}</p>
        </section>
      )}
      {versions.length > 0 && (
        <section aria-label={t('adminEmails.versions')}>
          <h3 className="font-semibold">{t('adminEmails.versions')}</h3>
          <ul className="mt-2 divide-y rounded-lg border text-sm">
            {versions.map(v => (
              <li key={v.id} className="flex flex-wrap justify-between gap-2 p-2">
                <span>v{v.version_no} · {t(`adminEmails.state.${v.status}`)}</span>
                <time className="text-gray-600" dateTime={v.published_at || v.created_at || undefined}>{formatSiteDate(v.published_at || v.created_at)}</time>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function RulesTab({ catalog, onChanged }) {
  const { t } = useTranslation()
  const [rules, setRules] = useState([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => setRules((await api('/rules')).rules), [])
  useEffect(() => { load().catch(() => setMessage(t('adminEmails.loadError'))) }, [load, t])
  async function toggle(rule) {
    setBusy(true); setMessage('')
    try {
      await api(`/rules/${rule.event_key}`, { method: 'PUT', body: JSON.stringify({ is_enabled: !rule.is_enabled }) })
      await load(); await onChanged()
    } catch (err) {
      setMessage(err.code === 'no_published_template' ? t('adminEmails.needsPublished', { locale: catalog.default_locale })
        : err.code === 'site_not_allowed' ? t('adminEmails.siteNotAllowed') : err.message)
    } finally { setBusy(false) }
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">{t('adminEmails.rulesNote')}</p>
      {rules.map(rule => (
        <div key={rule.event_key} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
          <div>
            <p className="font-semibold">{t('adminEmails.event.application_created_company.name')}</p>
            <p className="text-sm text-gray-600">{rule.is_enabled ? t('adminEmails.ruleOn') : t('adminEmails.ruleOff')}</p>
          </div>
          <button className={rule.is_enabled ? buttonClass : primaryClass} disabled={busy || !catalog.capabilities?.rules || (!rule.is_enabled && !catalog.site_allowed)} aria-pressed={rule.is_enabled} onClick={() => toggle(rule)}>
            {rule.is_enabled ? t('adminEmails.turnOff') : t('adminEmails.turnOn')}
          </button>
        </div>
      ))}
      {message && <p role="alert" className="text-sm font-medium text-red-800">{message}</p>}
    </div>
  )
}

function HistoryTab() {
  const { t } = useTranslation()
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    setError(false)
    api(`/history?page=${page}&per_page=25${status ? `&status=${status}` : ''}`).then(setData).catch(() => setError(true))
  }, [status, page])
  if (error) return <p role="alert" className="text-red-800">{t('adminEmails.loadError')}</p>
  if (!data) return <p role="status">{t('adminEmails.loading')}</p>
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">{t('adminEmails.historyNote')}</p>
      <label className="block text-sm font-medium sm:max-w-xs">{t('adminEmails.statusFilter')}
        <select className={inputClass} value={status} onChange={e => { setStatus(e.target.value); setPage(1) }}>
          <option value="">{t('adminEmails.allStatuses')}</option>
          {Object.keys(STATUS_COLORS).map(s => <option key={s} value={s}>{t(`adminEmails.status.${s}`)} ({data.status_counts[s] || 0})</option>)}
        </select>
      </label>
      {data.items.length === 0 ? <p className="rounded-lg border p-4 text-gray-600">{t('adminEmails.historyEmpty')}</p> : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50"><tr>
              {['when', 'event', 'recipient', 'status', 'detail'].map(c => <th key={c} scope="col" className="p-3">{t(`adminEmails.col.${c}`)}</th>)}
            </tr></thead>
            <tbody>{data.items.map(item => (
              <tr key={item.id} className="border-t">
                <td className="p-3 whitespace-nowrap"><time dateTime={item.created_at}>{formatSiteDate(item.created_at)}</time></td>
                <td className="p-3">{item.event_key}</td>
                <td className="p-3">{item.recipient || '—'}</td>
                <td className="p-3"><span className={`rounded px-2 py-0.5 text-xs font-semibold ${STATUS_COLORS[item.status] || ''}`}>{t(`adminEmails.status.${item.status}`, { defaultValue: item.status })}</span></td>
                <td className="p-3">{item.detail ? t(`adminEmails.detail.${item.detail}`, { defaultValue: item.detail }) : '—'}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      <Pager page={data.page} pages={data.pages} onPage={setPage} />
    </div>
  )
}

function NoRecipientTab() {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => { api(`/jobs-without-recipient?page=${page}&per_page=25`).then(setData).catch(() => setError(true)) }, [page])
  if (error) return <p role="alert" className="text-red-800">{t('adminEmails.loadError')}</p>
  if (!data) return <p role="status">{t('adminEmails.loading')}</p>
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">{t('adminEmails.noRecipientNote')}</p>
      <p className="font-semibold">{t('adminEmails.noRecipientTotal', { total: data.total })}</p>
      {data.items.length === 0 ? (
        <p className="flex items-center gap-2 rounded-lg border p-4 text-green-800"><CheckCircle2 size={18} aria-hidden="true" />{t('adminEmails.noRecipientNone')}</p>
      ) : (
        <ul className="divide-y rounded-lg border text-sm">
          {data.items.map(item => <li key={item.job_id} className="flex flex-wrap justify-between gap-2 p-3"><span className="font-medium">{item.title}</span><span className="text-gray-600">{item.company_name}</span></li>)}
        </ul>
      )}
      <Pager page={data.page} pages={Math.max(1, Math.ceil(data.total / data.per_page))} onPage={setPage} />
    </div>
  )
}

function Pager({ page, pages, onPage }) {
  const { t } = useTranslation()
  if (pages <= 1) return null
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <button className={buttonClass} disabled={page <= 1} onClick={() => onPage(page - 1)}>{t('adminEmails.prev')}</button>
      <span>{t('adminEmails.pageOf', { page, pages })}</span>
      <button className={buttonClass} disabled={page >= pages} onClick={() => onPage(page + 1)}>{t('adminEmails.next')}</button>
    </div>
  )
}
