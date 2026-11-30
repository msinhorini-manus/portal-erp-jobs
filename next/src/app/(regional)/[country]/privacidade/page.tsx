import { pageMetadata } from '@/lib/regional-seo.server'
import type { Metadata } from 'next'
import Link from '@/components/RegionalLink'
import { LegalPage } from '@/components/legal/LegalPage'
import { getSiteContext } from '@/lib/site-resolver.server'
import { getT } from '@/i18n'
import { rich } from '@/lib/i18n-rich'
import { legalDate } from '@/lib/legal-date'
export default async function PrivacyPage({ params }: { params: Promise<{ country: string }> }) {
  const { site } = await getSiteContext((await params).country)
  const t = getT(site)
  const cls = 'font-semibold text-blue-700 underline'
  const mail = <a className={cls} href="mailto:privacidade@portalerp.com.br">privacidade@portalerp.com.br</a>
  const keys = [1, 2, 3, 4, 5, 6, 7, 8] as const
  return <LegalPage t={t} eyebrow={t('privacy.eyebrow')} title={t('privacy.title')} updated={legalDate(site.locale)} introduction={<p>{rich(t('privacy.intro'), { brand: <strong>Portal ERP Jobs</strong> })}</p>} sections={keys.map(i => ({ title: t(`privacy.s${i}.title` as any), paragraphs: [<p key="a">{i === 8 ? rich(t('privacy.s8.body'), { email: mail, policy: <a className={cls} href="https://portalerp.com/privacidade" target="_blank" rel="noopener noreferrer">{t('privacy.policyLink')}</a>, terms: <Link className={cls} href="/termos">{t('privacy.termsLink')}</Link> }) : t(`privacy.s${i}.body` as any)}</p>] }))} />
}
export async function generateMetadata({ params, searchParams }: { params: Promise<{ country: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { country } = await params
  const { site } = await getSiteContext(country)
  const t = getT(site)
  return pageMetadata({ title: t('privacy.title'), description: t('privacy.meta') }, '/privacidade', country, await searchParams)
}
