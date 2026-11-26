import '@/i18n.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { appFetch } from '@/lib/regional-runtime.js'

const button = 'rounded-lg border px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50'
const input = 'mt-1 w-full min-w-0 rounded-lg border px-3 py-2'

export default function AdminCompanyAccess({ companyId, approved }) {
  const { t, i18n } = useTranslation()
  const tr = key => t(`adminCompanyAccess.${key}`)
  const [data, setData] = useState({ members: [], invitations: [], site: {} })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', position: '', role: 'owner' })
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [modalError, setModalError] = useState('')
  const active = useRef(null)
  const dialog = useRef(null)
  const trigger = useRef(null)
  const guarded = useRef(false)

  const request = useCallback(async (path, options = {}) => {
    const response = await appFetch(`/api/admin/companies/${companyId}${path}`, {
      ...options, cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('authToken')}` },
    })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || t('adminCompanyAccess.error'))
    return body
  }, [companyId, t])

  const load = useCallback(async signal => {
    setLoading(true)
    setError('')
    try { setData(await request('/access', { signal })) }
    catch (e) { if (e.name !== 'AbortError') setError(e.message) }
    finally { if (!signal.aborted) setLoading(false) }
  }, [request])

  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    if (approved) load(controller.signal)
    return () => controller.abort()
  }, [approved, load])

  useEffect(() => {
    if (!open) return
    const prior = document.activeElement
    dialog.current?.querySelector('input, button')?.focus()
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!guarded.current) setOpen(false) }
      if (e.key !== 'Tab') return
      const items = Array.from(dialog.current?.querySelectorAll('input, select, button, a[href]') || []).filter(el => !el.disabled)
      const first = items[0], last = items.at(-1)
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('keydown', onKey, true); prior?.focus() }
  }, [open, link])

  const show = () => {
    setForm({ name: '', email: '', position: '', role: 'owner' })
    setLink(''); setCopied(false); setModalError(''); setOpen(true)
  }
  const mutate = async (path, method, body, inModal = false) => {
    if (guarded.current) return
    guarded.current = true; setBusy(true); setModalError(''); setError('')
    try {
      const result = await request(path, { method, body: body ? JSON.stringify(body) : undefined, signal: active.current.signal })
      if (active.current.signal.aborted) return
      if (result.invitation_url) { setLink(result.invitation_url); setCopied(false); setOpen(true) }
      await load(active.current.signal)
    } catch (e) { if (e.name !== 'AbortError') (inModal ? setModalError : setError)(e.message) }
    finally { guarded.current = false; if (!active.current.signal.aborted) setBusy(false) }
  }
  const date = value => {
    try { return new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'short', timeZone: data.site.timezone || 'America/Sao_Paulo' }).format(new Date(value)) }
    catch { return '—' }
  }

  return <section className="min-w-0 space-y-3 border-t pt-4" aria-labelledby="company-access-title">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 id="company-access-title" className="text-lg font-semibold">{tr('title')}</h3>{approved && <button ref={trigger} type="button" className={button} disabled={busy} onClick={show}>{tr('invite')}</button>}</div>
    {!approved ? <p className="text-sm text-amber-800">{tr('approval')}</p> : <>
      {loading && <p role="status">{tr('loading')}</p>}
      {error && <div role="alert" className="text-sm text-red-800">{error} <button type="button" className={button} onClick={() => load(active.current.signal)}>{tr('retry')}</button></div>}
      <h4 className="font-medium">{tr('members')}</h4>
      {!loading && !data.members.length && <p className="text-sm text-gray-500">{tr('noMembers')}</p>}
      {data.members.map(m => <div key={m.id} className="min-w-0 rounded-lg border p-3 text-sm"><p className="font-semibold">{m.name}</p><p className="break-all">{m.email}</p><p>{tr(`roles.${m.role}`)} · {tr(m.is_active ? 'active' : 'inactive')}{!m.invitation_accepted && ` · ${tr('awaitingAcceptance')}`}</p>{m.position && <p>{m.position}</p>}</div>)}
      <h4 className="font-medium">{tr('invitations')}</h4>
      {!loading && !data.invitations.length && <p className="text-sm text-gray-500">{tr('noInvitations')}</p>}
      {data.invitations.map(i => <div key={i.id} className="min-w-0 rounded-lg border p-3 text-sm"><p className="font-semibold">{i.name}</p><p className="break-all">{i.email}</p><p>{tr(`roles.${i.role}`)} · {tr(`statuses.${i.status}`)}</p><p>{tr('expires')}: {date(i.expires_at)}</p>{['pending', 'expired'].includes(i.status) && <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={() => { setModalError(''); mutate(`/invitations/${i.id}/resend`, 'POST') }}>{tr('resend')}</button>{i.status === 'pending' && <button type="button" className={button} disabled={busy} onClick={() => { if (window.confirm(tr('confirmCancel'))) mutate(`/invitations/${i.id}`, 'DELETE') }}>{tr('cancelInvitation')}</button>}</div>}</div>)}
    </>}
    {open && createPortal(<div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" onClick={e => e.stopPropagation()}>
      <form ref={dialog} role="dialog" aria-modal="true" aria-labelledby="admin-invite-title" className="max-h-[90vh] w-full min-w-0 max-w-lg space-y-4 overflow-y-auto rounded-xl bg-white p-4 sm:p-6" onSubmit={e => { e.preventDefault(); e.stopPropagation(); mutate('/invitations', 'POST', form, true) }}>
        <h2 id="admin-invite-title" className="text-xl font-semibold">{tr(link ? 'generated' : 'invite')}</h2>
        {link ? <><p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{tr('manualWarning')}</p><label className="block text-sm font-medium">{tr('link')}<input autoFocus className={`${input} text-sm`} readOnly value={link} onFocus={e => e.target.select()} /></label><button type="button" className={button} onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true) } catch { setModalError(tr('copyFallback')) } }}>{tr(copied ? 'copied' : 'copy')}</button></> : <>
          {['name', 'email', 'position'].map(field => <label key={field} className="block text-sm font-medium">{tr(field)}<input className={input} type={field === 'email' ? 'email' : 'text'} required={field !== 'position'} maxLength={field === 'position' ? 100 : 255} autoComplete={field === 'position' ? 'organization-title' : field} value={form[field]} onChange={e => setForm({ ...form, [field]: e.target.value })} /></label>)}
          <label className="block text-sm font-medium">{tr('role')}<select className={input} value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>{['owner', 'admin', 'hr', 'viewer'].map(role => <option key={role} value={role}>{tr(`roles.${role}`)}</option>)}</select></label>
          <p className="text-sm text-gray-600">{tr('roleHelp')}</p>
        </>}
        {modalError && <p role="alert" className="text-sm text-red-800">{modalError}</p>}
        <div className="flex flex-wrap justify-end gap-3"><button type="button" className={button} disabled={busy} onClick={() => { setOpen(false); setLink(''); trigger.current?.focus() }}>{tr('close')}</button>{!link && <button className="rounded-lg bg-green-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={busy}>{tr(busy ? 'processing' : 'create')}</button>}</div>
      </form>
    </div>, document.body)}
  </section>
}
