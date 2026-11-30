import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { regionalRedirect } from '@/lib/regional-redirect.server'
import { getT } from '@/i18n'

import { CandidateDashboard } from '@/components/candidate/CandidateDashboard'
import { ACCESS_COOKIE, REFRESH_COOKIE } from '@/lib/candidate-bff'
import { getSiteContext } from '@/lib/site-resolver.server'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.cand.dashboard'), robots: { index: false, follow: false } }
}

export default async function CandidateDashboardPage() {
  const [cookieStore, { locale }] = await Promise.all([cookies(), getSiteContext()])
  if (!cookieStore.has(ACCESS_COOKIE) && !cookieStore.has(REFRESH_COOKIE)) {
    await regionalRedirect('/candidato/login')
  }
  return <CandidateDashboard locale={locale} />
}
