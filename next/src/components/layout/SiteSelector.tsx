'use client'

import type { RegionalSite } from '@/lib/site'
import { requireRegionalBaseUrl } from '@/lib/site'
import { useT } from '@/i18n/client'
import { candidateFetch } from '@/lib/candidate-client'

type Props = {
  currentSite: RegionalSite
  sites: RegionalSite[]
  compact?: boolean
}

export function SiteSelector({ currentSite, sites, compact = false }: Props) {
  const t = useT()
  async function changeSite(code: string) {
    const target = sites.find((site) => site.code === code)
    if (!target || target.code === currentSite.code) return

    const origin = requireRegionalBaseUrl(target)
    // Candidate with a live session keeps it in the new country. Any failure
    // (no session, inactive country) just navigates normally, as before.
    let consent = false
    try {
      const result = await candidateFetch<{ consent_required?: boolean }>(
        `/bff/candidate-switch/${target.code.toLowerCase()}`,
        { method: 'POST', body: '{}' },
      )
      consent = Boolean(result.consent_required)
    } catch { /* sem sessão de candidato: navegação simples */ }
    window.location.assign(consent ? `${origin}/candidato/dashboard?consent=1` : origin)
  }

  return (
    <label className={`flex items-center gap-2 ${compact ? 'w-full' : ''}`}>
      <span className="sr-only">{t('site.country')}</span>
      <select
        aria-label={t('site.country')}
        value={currentSite.code}
        onChange={(event) => changeSite(event.target.value)}
        disabled={sites.length <= 1}
        className={`rounded-md border border-white/20 bg-white/10 px-2 py-1.5 text-sm text-white outline-none transition-colors focus:border-portal-orange ${compact ? 'w-full' : ''} disabled:cursor-default disabled:opacity-80`}
      >
        {sites.map((site) => (
          <option key={site.code} value={site.code} className="text-gray-900">
            {site.name}
          </option>
        ))}
      </select>
    </label>
  )
}
