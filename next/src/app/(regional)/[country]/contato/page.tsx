import { pageMetadata } from '@/lib/regional-seo.server'
import type { Metadata } from 'next'
import { getSiteContext } from '@/lib/site-resolver.server'
import { getT } from '@/i18n'


export default async function ContactPage({ params }: { params: Promise<{ country: string }> }) {
  const { site } = await getSiteContext((await params).country)
  const t = getT(site)
  return <div className="bg-slate-50 py-16"><div className="mx-auto max-w-4xl px-5"><h1 className="font-display text-4xl font-bold text-portal-dark sm:text-5xl">{t('contact.h1')}</h1><p className="mt-4 text-lg leading-8 text-slate-600">{t('contact.lead')}</p><div className="mt-8 grid gap-5 sm:grid-cols-2"><a href="mailto:contato@portalerp.com.br?subject=Portal%20ERP%20Jobs" className="rounded-2xl border bg-white p-6 shadow-sm"><h2 className="text-xl font-bold text-portal-dark">{t('contact.generalTitle')}</h2><p className="mt-2 text-slate-600">{t('contact.generalBody')}</p><p className="mt-4 font-semibold text-blue-700">contato@portalerp.com.br</p></a><a href="mailto:privacidade@portalerp.com.br?subject=Privacidade%20Portal%20ERP%20Jobs" className="rounded-2xl border bg-white p-6 shadow-sm"><h2 className="text-xl font-bold text-portal-dark">{t('contact.privacyTitle')}</h2><p className="mt-2 text-slate-600">{t('contact.privacyBody')}</p><p className="mt-4 font-semibold text-blue-700">privacidade@portalerp.com.br</p></a></div></div></div>
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ country: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { country } = await params
  const { site } = await getSiteContext(country)
  const t = getT(site)
  return pageMetadata({ title: t('contact.title'), description: t('contact.meta') }, '/contato', country, await searchParams)
}
