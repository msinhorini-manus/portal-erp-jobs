'use client'

import Link from '@/components/RegionalLink'
import { useRouter } from '@/lib/regional-navigation'
import { FormEvent, useEffect, useState } from 'react'

import { AuthShell, buttonClass, inputClass } from './AuthShell'
import { useT } from '@/i18n/client'
import { authPath, candidateFetch, clearLegacyCandidateSession, safeReturnPath } from '@/lib/candidate-client'

export function CandidateLoginForm(_props: { locale?: string } = {}) {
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
    setLoading(true)
    setError('')
    const form = new FormData(event.currentTarget)
    try {
      await candidateFetch(authPath('login'), {
        method: 'POST',
        body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
      })
      router.replace(returnPath)
      router.refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('auth.signInFailed'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title={t('auth.candidate.loginTitle')}
      description={t('auth.candidate.loginDesc')}
    >
      <form onSubmit={submit} className="space-y-4">
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        <label className="block text-sm font-medium text-slate-700">
          {t('auth.email')}
          <input className={`${inputClass} mt-1`} name="email" type="email" autoComplete="email" required />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          {t('auth.password')}
          <input className={`${inputClass} mt-1`} name="password" type="password" autoComplete="current-password" required />
        </label>
        <button className={buttonClass} disabled={loading} type="submit">
          {loading ? t('auth.signingIn') : t('auth.signIn')}
        </button>
      </form>
      <div className="mt-5 space-y-2 text-center text-sm">
        <Link className="font-medium text-[#003570] hover:underline" href="/recuperar-senha">
          {t('auth.forgot')}
        </Link>
        <p className="text-slate-600">
          {t('auth.noAccount')}{' '}
          <Link className="font-semibold text-orange-600 hover:underline" href={`/candidato/cadastro?redirect=${encodeURIComponent(returnPath)}`}>
            {t('auth.createAccount')}
          </Link>
        </p>
      </div>
    </AuthShell>
  )
}
