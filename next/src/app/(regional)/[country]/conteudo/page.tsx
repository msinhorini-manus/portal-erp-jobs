import { pageMetadata } from '@/lib/regional-seo.server'
import { Metadata } from 'next'
import { getSiteContext } from '@/lib/site-resolver.server'
import { getT } from '@/i18n'
import Link from '@/components/RegionalLink'
import { ArrowRight, BarChart3, BriefcaseBusiness, Layers3, Newspaper } from 'lucide-react'

const resources = [
  { href: '/tecnologias', tk: 'tech', icon: Layers3, external: false },
  { href: '/areas', tk: 'areas', icon: BriefcaseBusiness, external: false },
  { href: '/salarios', tk: 'salary', icon: BarChart3, external: false },
  { href: 'https://portalerp.com/br', tk: 'intel', icon: Newspaper, external: true },
]

export default async function ContentPage({ params }: { params: Promise<{ country: string }> }) {
  const { site } = await getSiteContext((await params).country)
  const t = getT(site)
  return <><section className="bg-gradient-to-r from-portal-dark to-portal-dark-light py-16 text-white"><div className="container mx-auto px-6"><p className="text-sm font-bold uppercase tracking-[0.18em] text-orange-400">{t('content.eyebrow')}</p><h1 className="mt-3 text-4xl font-bold md:text-5xl">{t('content.h1')}</h1><p className="mt-4 max-w-3xl text-xl text-white/90">{t('content.lead')}</p></div></section><section className="container mx-auto px-6 py-12"><div className="grid gap-6 md:grid-cols-2">{resources.map(resource => { const Icon = resource.icon; return <Link key={resource.href} href={resource.href} target={resource.external ? '_blank' : undefined} rel={resource.external ? 'noopener noreferrer' : undefined} className="group rounded-2xl border border-slate-200 bg-white p-7 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg"><Icon className="h-8 w-8 text-orange-600"/><h2 className="mt-5 text-2xl font-bold text-portal-dark">{t(`content.${resource.tk}Title` as any)}</h2><p className="mt-3 leading-7 text-slate-600">{t(`content.${resource.tk}Body` as any)}</p><span className="mt-5 inline-flex items-center gap-2 font-semibold text-blue-700">{t('content.access')} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1"/></span></Link>})}</div></section></>
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ country: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { country } = await params
  const { site } = await getSiteContext(country)
  const t = getT(site)
  return pageMetadata({ title: t('content.title'), description: t('content.meta') }, '/conteudo', country, await searchParams)
}
