'use client'

import Link from '@/components/RegionalLink'
import { FormEvent, useState } from 'react'

import { AuthShell, buttonClass, inputClass } from './AuthShell'
import { useT } from '@/i18n/client'
import { authPath, candidateFetch } from '@/lib/candidate-client'

export function ForgotPasswordForm(_props: { locale?: string } = {}) {
  const t = useT()
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    setError('')
    const form = new FormData(event.currentTarget)
    try {
      const result = await candidateFetch<{ message: string }>(authPath('forgot-password'), {
        method: 'POST',
        body: JSON.stringify({ email: form.get('email') }),
      })
      setMessage(result.message)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('auth.forgotUnavailable'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell title={t('auth.forgotTitle')} description={t('auth.forgotDesc')}>
      {message ? (
        <div className="space-y-5 text-center"><div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800">{message}</div><Link className="font-semibold text-[#003570] hover:underline" href="/candidato/login">{t('auth.backToLogin')}</Link></div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          <label className="block text-sm font-medium text-slate-700">{t('auth.email')}<input className={`${inputClass} mt-1`} name="email" type="email" autoComplete="email" required /></label>
          <button className={buttonClass} disabled={loading}>{loading ? t('auth.sending') : t('auth.forgotSend')}</button>
          <Link className="block text-center text-sm font-medium text-[#003570] hover:underline" href="/candidato/login">{t('auth.backToLogin')}</Link>
        </form>
      )}
    </AuthShell>
  )
}
