'use client'

import Link from '@/components/RegionalLink'
import { FormEvent, useEffect, useState } from 'react'

import { AuthShell, buttonClass, inputClass } from './AuthShell'
import { useT } from '@/i18n/client'
import { authPath, candidateFetch } from '@/lib/candidate-client'
import { companyAuthPath, companyFetch } from '@/lib/company-client'

export function ResetPasswordForm({ token, accountType = 'candidate' }: { locale?: string; token: string; accountType?: 'candidate' | 'company' }) {
  const t = useT()
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState('')
  const [resetToken, setResetToken] = useState(token)
  const [ready, setReady] = useState(Boolean(token))
  const loginPath = accountType === 'company' ? '/empresa/login' : '/candidato/login'
  const recoveryPath = accountType === 'company' ? '/empresa/recuperar-senha' : '/recuperar-senha'

  useEffect(() => {
    const privateToken = new URLSearchParams(window.location.hash.slice(1)).get('token')
    if (!token && privateToken) {
      setResetToken(privateToken)
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
    setReady(true)
  }, [token])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password') || '')
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
      setError(t('auth.passwordWeak'))
      return
    }
    if (password !== form.get('confirm_password')) {
      setError(t('auth.passwordMismatch'))
      return
    }
    setLoading(true)
    setError('')
    try {
      const options = { method: 'POST', body: JSON.stringify({ token: resetToken, new_password: password }) }
      if (accountType === 'company') await companyFetch(companyAuthPath('reset-password'), options)
      else await candidateFetch(authPath('reset-password'), options)
      setSuccess(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('auth.reset.expired'))
    } finally {
      setLoading(false)
    }
  }

  if (!ready) return <AuthShell title={t('auth.reset.validating')} description={t('auth.reset.wait')}><p className="text-sm">{t('auth.reset.loading')}</p></AuthShell>
  if (!resetToken) {
    return <AuthShell title={t('auth.reset.invalidTitle')} description={t('auth.reset.invalidDesc')}><Link className={buttonClass} href={recoveryPath}>{t('auth.reset.requestNew')}</Link></AuthShell>
  }
  return (
    <AuthShell title={t('auth.reset.title')} description={t('auth.reset.desc')}>
      {success ? (
        <div className="space-y-5 text-center"><div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800">{t('auth.reset.success')}</div><Link className={buttonClass} href={loginPath}>{t('auth.signIn')}</Link></div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          <label className="block text-sm font-medium text-slate-700">{t('auth.reset.newPassword')}<input className={`${inputClass} mt-1`} name="password" type="password" autoComplete="new-password" required /></label>
          <label className="block text-sm font-medium text-slate-700">{t('auth.confirmPassword')}<input className={`${inputClass} mt-1`} name="confirm_password" type="password" autoComplete="new-password" required /></label>
          <p className="text-xs text-slate-500">{t('auth.passwordRule')}</p>
          <button className={buttonClass} disabled={loading}>{loading ? t('auth.reset.updating') : t('auth.reset.update')}</button>
        </form>
      )}
    </AuthShell>
  )
}
