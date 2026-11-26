import '@/i18n.js'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { appFetch, regionalHref } from '@/lib/regional-runtime.js'

export default function CompanyInvitationPage() {
  const { token } = useParams()
  const { t } = useTranslation()
  const tr = key => t(`companyInvitation.${key}`)
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [terms, setTerms] = useState(false)
  const [privacy, setPrivacy] = useState(false)
  const controller = useRef(null)
  const saving = useRef(false)
  const path = `/api/company-team/invitations/${encodeURIComponent(token)}`

  useEffect(() => {
    const abort = new AbortController()
    controller.current = abort
    setLoading(true); setError(''); setAccepted(false)
    appFetch(path, { signal: abort.signal, cache: 'no-store' }).then(async response => {
      const body = await response.json()
      if (!response.ok) throw new Error(t('companyInvitation.invalid'))
      setDetail(body)
    }).catch(e => { if (e.name !== 'AbortError') setError(e.message) })
      .finally(() => { if (!abort.signal.aborted) setLoading(false) })
    return () => abort.abort()
  }, [path, t])

  const accept = async e => {
    e.preventDefault()
    if (saving.current) return
    if (!detail.existing_user && password !== confirmation) { setError(tr('mismatch')); return }
    saving.current = true; setBusy(true); setError('')
    try {
      const response = await appFetch(path, { method: 'POST', cache: 'no-store', signal: controller.current.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password, accept_terms: terms, accept_privacy: privacy }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || tr('error'))
      setPassword(''); setConfirmation(''); setAccepted(true)
      // Remove the sensitive token from the current history entry after use.
      window.history.replaceState(null, '', regionalHref('/empresa/convite/concluido'))
    } catch (err) { if (err.name !== 'AbortError') setError(err.message) }
    finally { saving.current = false; if (!controller.current.signal.aborted) setBusy(false) }
  }

  return <main className="flex min-h-screen items-center justify-center bg-gray-50 p-4"><section className="w-full min-w-0 max-w-lg space-y-5 rounded-xl border bg-white p-5 sm:p-8">
    <p className="text-sm font-semibold text-orange-700">Portal ERP Jobs</p><h1 className="text-2xl font-bold">{tr('title')}</h1>
    {loading && <p role="status">{tr('loading')}</p>}
    {error && <p role="alert" className="break-words text-red-800">{error}</p>}
    {accepted ? <><p role="status">{tr('success')}</p><Link className="block rounded-lg bg-green-700 px-4 py-3 text-center font-semibold text-white" to="/empresa/login">{tr('login')}</Link></> : detail && <form onSubmit={accept} className="space-y-4">
      <p className="break-words font-semibold">{detail.company_name}</p><p>{detail.invitation.name} · {t(`adminCompanyAccess.roles.${detail.invitation.role}`)}</p><p className="break-all text-sm text-gray-600">{detail.invitation.email}</p>
      <p className="text-sm">{tr(detail.existing_user ? 'existingPassword' : 'passwordHelp')}</p>
      <label className="block text-sm font-medium">{tr('password')}<input className="mt-1 w-full min-w-0 rounded-lg border p-3" type="password" autoComplete={detail.existing_user ? 'current-password' : 'new-password'} required minLength={8} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} /></label>
      {!detail.existing_user && <label className="block text-sm font-medium">{tr('confirmPassword')}<input className="mt-1 w-full min-w-0 rounded-lg border p-3" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>}
      <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" required checked={terms} onChange={e => setTerms(e.target.checked)} /><span>{tr('acceptTerms')} <a className="underline" href={regionalHref('/termos')} target="_blank" rel="noreferrer">{tr('terms')}</a></span></label>
      <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" required checked={privacy} onChange={e => setPrivacy(e.target.checked)} /><span>{tr('acceptPrivacy')} <a className="underline" href={regionalHref('/privacidade')} target="_blank" rel="noreferrer">{tr('privacy')}</a></span></label>
      <button className="w-full rounded-lg bg-green-700 p-3 font-semibold text-white disabled:opacity-50" disabled={busy || !terms || !privacy}>{tr(busy ? 'processing' : 'accept')}</button>
    </form>}
  </section></main>
}
