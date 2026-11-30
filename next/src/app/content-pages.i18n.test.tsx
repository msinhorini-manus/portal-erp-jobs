import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ getSiteContext: vi.fn() }))
vi.stubGlobal('React', React)
vi.mock('@/lib/site-resolver.server', () => ({ getSiteContext: mocks.getSiteContext }))
vi.mock('@/lib/api', () => ({ getSkills: vi.fn().mockResolvedValue([{ id: 1, name: 'SAP' }]) }))
vi.mock('@/components/RegionalLink', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement('a', { href }, children) }))
vi.mock('@/lib/regional-seo.server', () => ({ pageMetadata: vi.fn(async (m: unknown) => m) }))
import Contact, { generateMetadata as contactMeta } from './(regional)/[country]/contato/page'
import About from './(regional)/[country]/sobre/page'
import Content from './(regional)/[country]/conteudo/page'
import Tech from './(regional)/[country]/tecnologias/page'
import Salaries from './(regional)/[country]/salarios/page'
import Terms from './(regional)/[country]/termos/page'
import Privacy from './(regional)/[country]/privacidade/page'
import { getT } from '@/i18n'
import type { RegionalSite } from '@/lib/site'
const mk = (code: string, locale: string): RegionalSite => ({ id: 1, code, name: code, country_code: code, locale, currency_code: 'USD', timezone: 'UTC', canonical_origin: 'https://jobs.portalerp.com', url_prefix: `/${code.toLowerCase()}`, is_active: true })
const sites = [mk('BR', 'pt-BR'), mk('MX', 'es'), mk('US', 'en'), mk('PT', 'pt-PT')]
const ptBR = getT(sites[0])
const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/'/g, '&#x27;')
const p = (code: string) => ({ params: Promise.resolve({ country: code.toLowerCase() }) })
const pages: Array<[string, any, string[]]> = [
  ['contato', Contact, ['contact.h1', 'contact.lead', 'contact.generalTitle', 'contact.privacyTitle']],
  ['sobre', About, ['about.h1', 'about.proTitle', 'about.companyBody']],
  ['conteudo', Content, ['content.h1', 'content.techTitle', 'content.salaryBody', 'content.access']],
  ['tecnologias', Tech, ['tech.title', 'tech.lead', 'tech.count']],
  ['termos', Terms, ['terms.title', 'terms.s1.title', 'terms.s4.body', 'terms.s8.title']],
  ['privacidade', Privacy, ['privacy.title', 'privacy.s2.body', 'privacy.s7.title', 'privacy.s8.title']],
]
beforeEach(() => vi.clearAllMocks())
describe.each(sites)('content pages in %o', site => {
  const t = getT(site)
  it.each(pages)('%s is translated', async (_n, Page, keys) => {
    mocks.getSiteContext.mockResolvedValue({ site, locale: site.locale })
    const html = renderToStaticMarkup(await Page(p(site.country_code)))
    for (const key of keys) {
      const text = t(key as any, { n: 1 })
      expect(html).toContain(esc(text))
      if (site.code !== 'BR' && text !== ptBR(key as any, { n: 1 })) expect(html).not.toContain(esc(ptBR(key as any, { n: 1 })))
    }
    if (['contato', 'termos', 'privacidade'].includes(_n)) expect(html).toContain('mailto:')
  })
  it('legal pages show the localized date and a contact link', async () => {
    mocks.getSiteContext.mockResolvedValue({ site, locale: site.locale })
    const html = renderToStaticMarkup(await Terms(p(site.country_code)))
    expect(html).toContain(esc(t('legal.helpLink')))
    expect(html).toMatch(/2026/)
    if (site.code === 'BR') expect(html).toContain('29 de setembro de 2026')
  })
  it('salary ranges only on Brazil', async () => {
    mocks.getSiteContext.mockResolvedValue({ site, locale: site.locale })
    const html = renderToStaticMarkup(await Salaries(p(site.country_code)))
    if (site.code === 'BR') { expect(html).toContain('R$ 5.000'); expect(html).toContain('Ver vagas nesta faixa') }
    else { expect(html).not.toContain('R$'); expect(html).toContain(esc(t('salaries.unavailable'))) }
  })
  it('metadata is localized', async () => {
    mocks.getSiteContext.mockResolvedValue({ site, locale: site.locale })
    const meta: any = await contactMeta({ params: p(site.country_code).params, searchParams: Promise.resolve({}) })
    expect(meta.title).toBe(t('contact.title'))
  })
})
