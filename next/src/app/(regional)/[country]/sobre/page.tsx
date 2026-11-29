import { pageMetadata } from '@/lib/regional-seo.server'
import type { Metadata } from 'next'
import { getSiteContext } from '@/lib/site-resolver.server'
import { getT } from '@/i18n'
import Link from '@/components/RegionalLink'


export default async function AboutPage({ params }: { params: Promise<{ country: string }> }) {
  const { site } = await getSiteContext((await params).country)
  const t = getT(site)
  return <div className="bg-slate-50 py-16"><div className="mx-auto max-w-5xl px-5"><section className="rounded-3xl bg-portal-dark p-8 text-white sm:p-12"><p className="text-sm font-bold uppercase tracking-[0.18em] text-orange-400">{t('about.eyebrow')}</p><h1 className="mt-4 font-display text-4xl font-bold sm:text-6xl">{t('about.h1')}</h1><p className="mt-5 max-w-3xl text-lg leading-8 text-slate-200">{t('about.lead')}</p></section><div className="mt-8 grid gap-6 md:grid-cols-2"><section className="rounded-2xl border bg-white p-7"><h2 className="text-2xl font-bold text-portal-dark">{t('about.proTitle')}</h2><p className="mt-3 leading-7 text-slate-600">{t('about.proBody')}</p><Link href="/candidato/cadastro" className="mt-5 inline-block font-semibold text-blue-700 underline">{t('about.proLink')}</Link></section><section className="rounded-2xl border bg-white p-7"><h2 className="text-2xl font-bold text-portal-dark">{t('about.companyTitle')}</h2><p className="mt-3 leading-7 text-slate-600">{t('about.companyBody')}</p><Link href="/empresa/cadastro" className="mt-5 inline-block font-semibold text-blue-700 underline">{t('about.companyLink')}</Link></section></div></div></div>
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ country: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { country } = await params
  const { site } = await getSiteContext(country)
  const t = getT(site)
  return pageMetadata({ title: t('about.title'), description: t('about.meta') }, '/sobre', country, await searchParams)
}
