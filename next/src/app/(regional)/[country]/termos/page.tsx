import { pageMetadata } from '@/lib/regional-seo.server'
import type { Metadata } from 'next'
import Link from '@/components/RegionalLink'
import { LegalPage } from '@/components/legal/LegalPage'
import { getSiteContext } from '@/lib/site-resolver.server'
import { getT } from '@/i18n'
import { rich } from '@/lib/i18n-rich'
import { legalDate } from '@/lib/legal-date'
export default async function TermsPage({ params }: { params: Promise<{ country: string }> }) {
  const { site } = await getSiteContext((await params).country)
  const t = getT(site)
  const mail = <a className="font-semibold text-blue-700 underline" href="mailto:contato@portalerp.com.br">contato@portalerp.com.br</a>
  const keys = [1, 2, 3, 4, 5, 6, 7, 8] as const
  return <LegalPage t={t} eyebrow={t('terms.eyebrow')} title={t('terms.title')} updated={legalDate(site.locale)} introduction={<p>{rich(t('terms.intro'), { brand: <strong>Portal ERP Jobs</strong>, privacy: <Link href="/privacidade" className="font-semibold text-blue-700 underline">{t('terms.privacyLink')}</Link> })}</p>} sections={keys.map(i => ({ title: t(`terms.s${i}.title` as any), paragraphs: [<p key="a">{i === 8 ? rich(t('terms.s8.body'), { email: mail }) : t(`terms.s${i}.body` as any)}</p>] }))} />
}
export async function generateMetadata({ params, searchParams }: { params: Promise<{ country: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { country } = await params
  const { site } = await getSiteContext(country)
  const t = getT(site)
  return pageMetadata({ title: t('terms.title'), description: t('terms.meta') }, '/termos', country, await searchParams)
}
