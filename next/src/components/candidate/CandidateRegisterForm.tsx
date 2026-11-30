'use client'

import Link from '@/components/RegionalLink'
import { useRouter } from '@/lib/regional-navigation'
import { FormEvent, useEffect, useState } from 'react'

import { AuthShell, buttonClass, inputClass } from './AuthShell'
import { useT } from '@/i18n/client'
import { authPath, candidateFetch, clearLegacyCandidateSession, safeReturnPath } from '@/lib/candidate-client'

export function CandidateRegisterForm(_props: { locale?: string } = {}) {
  const t = useT()
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [returnPath, setReturnPath] = useState('/candidato/dashboard')

  useEffect(() => {
    clearLegacyCandidateSession()
    setReturnPath(safeReturnPath(new URLSearchParams(window.location.search).get('redirect')))
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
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
    try {
      await candidateFetch(authPath('register'), {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          email: form.get('email'),
          phone: form.get('phone'),
          current_position: form.get('current_position'),
          password,
          accept_terms: form.get('accept_terms') === 'on',
          accept_privacy: form.get('accept_privacy') === 'on',
        }),
      })
      router.replace(returnPath)
      router.refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('auth.createFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title={t('auth.candidate.registerTitle')}
      description={t('auth.candidate.registerDesc')}
    >
      <form onSubmit={submit} className="space-y-4">
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        <label className="block text-sm font-medium text-slate-700">{t('auth.candidate.name')}<input className={`${inputClass} mt-1`} name="name" autoComplete="name" required /></label>
        <label className="block text-sm font-medium text-slate-700">{t('auth.email')}<input className={`${inputClass} mt-1`} name="email" type="email" autoComplete="email" required /></label>
        <label className="block text-sm font-medium text-slate-700">{t('auth.candidate.phone')}<input className={`${inputClass} mt-1`} name="phone" type="tel" autoComplete="tel" /></label>
        <label className="block text-sm font-medium text-slate-700">{t('auth.candidate.position')}<input className={`${inputClass} mt-1`} name="current_position" /></label>
        <label className="block text-sm font-medium text-slate-700">{t('auth.password')}<input className={`${inputClass} mt-1`} name="password" type="password" autoComplete="new-password" required /></label>
        <label className="block text-sm font-medium text-slate-700">{t('auth.confirmPassword')}<input className={`${inputClass} mt-1`} name="confirm_password" type="password" autoComplete="new-password" required /></label>
        <p className="text-xs text-slate-500">{t('auth.passwordRule')}</p>
        <label className="flex gap-3 text-sm text-slate-700"><input className="mt-1" type="checkbox" name="accept_terms" required /><span>{t('auth.acceptTermsPre')}<Link href="/termos" target="_blank" className="font-semibold text-blue-700 underline">{t('auth.termsLink')}</Link>.</span></label>
        <label className="flex gap-3 text-sm text-slate-700"><input className="mt-1" type="checkbox" name="accept_privacy" required /><span>{t('auth.acceptPrivacyPre')}<Link href="/privacidade" target="_blank" className="font-semibold text-blue-700 underline">{t('auth.privacyLink')}</Link>.</span></label>
        <button className={buttonClass} disabled={loading} type="submit">{loading ? t('auth.creating') : t('auth.createAccount')}</button>
      </form>
      <p className="mt-5 text-center text-sm text-slate-600">{t('auth.hasAccount')}{' '}<Link className="font-semibold text-orange-600 hover:underline" href={`/candidato/login?redirect=${encodeURIComponent(returnPath)}`}>{t('auth.signIn')}</Link></p>
    </AuthShell>
  )
}
