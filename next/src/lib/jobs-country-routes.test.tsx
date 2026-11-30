import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import type { RegionalSite } from './site'
import { JOB_SEGMENTS, jobCollection, publicJobPath, publicJobRelativePath } from './public-job-url-core.js'
import { publicJobCanonical } from './public-job-url'
import { decidePublicRoute, internalSegment, localizeInternalPath, localizedSegment } from './route-i18n'
import { regionalHref } from './regional-routes'
import { regionalSitemapXml } from './regional-sitemap'
import { notFoundResponse } from './not-found-response'
import { messagesFor } from '../i18n'
import { ptBR } from '../i18n/messages/pt-BR'
import { I18nProvider } from '../i18n/client'
const resolver = vi.hoisted(() => ({ getSiteContext: vi.fn(), getActiveSites: vi.fn() }))
const current = vi.hoisted(() => ({ country: 'br' }))
vi.mock('./site-resolver.server', () => resolver)
vi.mock('next/navigation', () => ({ useParams: () => current }))
vi.mock('next/link', () => ({ default: (props: Record<string, unknown>) => createElement('a', props) }))
import { pageMetadata } from './regional-seo.server'
import RegionalLink from '../components/RegionalLink'
import { proxy } from '../proxy'

const cases = [
  ['BR', 'pt-BR', 'vagas', 'Vagas'], ['PT', 'pt-PT', 'ofertas-de-emprego', 'Ofertas de emprego'],
  ['MX', 'es-MX', 'vacantes', 'Vacantes'], ['CO', 'es-CO', 'vacantes', 'Vacantes'],
  ['PE', 'es-PE', 'vacantes', 'Vacantes'], ['EC', 'es-EC', 'vacantes', 'Vacantes'],
  ['AR', 'es-AR', 'empleos', 'Empleos'], ['CL', 'es-CL', 'empleos', 'Empleos'],
  ['ES', 'es-ES', 'ofertas-de-empleo', 'Ofertas de empleo'],
  ['US', 'en-US', 'jobs', 'Jobs'], ['CA', 'en-CA', 'jobs', 'Jobs'], ['AU', 'en-AU', 'jobs', 'Jobs'],
] as const
const makeSite = (code: string, locale: string): RegionalSite => ({ id: 1, code, country_code: code, name: code, locale, currency_code: 'USD', timezone: 'UTC', url_prefix: `/${code.toLowerCase()}`, canonical_origin: 'https://jobs.portalerp.com', is_active: true })
const sites = cases.map(([code, locale]) => makeSite(code, locale))
const job = { id: 12, site_id: 1, is_active: true, status: 'active', public_company_slug: 'acme', public_title_slug: 'dev' }
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
const mockFetch = (site: RegionalSite, data = job) => {
  const fetcher = vi.fn().mockResolvedValueOnce(response({ site, locale: site.locale })).mockResolvedValueOnce(response(data))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
const legacy = (locale: string) => locale.startsWith('es') ? 'vacantes' : locale.startsWith('en') ? 'jobs' : 'vagas'
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks() })

describe('coleção pública de vagas por país — 12 países', () => {
  it.each(cases)('%s: listagem, detalhe, labels, Link e sitemap compartilham o segmento %s', (code, locale, segment, label) => {
    const site = makeSite(code, locale)
    const detail = `${site.url_prefix}/${segment}/acme/dev/12`
    expect(JOB_SEGMENTS[code]).toBe(segment)
    expect(jobCollection(locale, code.toLowerCase())).toBe(segment)
    expect(jobCollection(locale)).toBe(segment)
    expect(localizedSegment('vagas', locale, code)).toBe(segment)
    expect(internalSegment(segment, locale, code)).toBe('vagas')
    expect(regionalHref(site, 'jobs.index')).toBe(`${site.url_prefix}/${segment}`)
    expect(regionalHref(site, 'jobs.detail', { id: 12, companySlug: 'acme', titleSlug: 'dev' })).toBe(detail)
    expect(publicJobPath(job, site)).toBe(detail)
    expect(publicJobRelativePath(job, locale, code)).toBe(`/${segment}/acme/dev/12`)
    expect(publicJobCanonical(job, site)).toBe(`https://jobs.portalerp.com${detail}`)
    expect(localizeInternalPath('/vagas?page=2#results', locale, code)).toBe(`/${segment}?page=2#results`)
    expect(localizeInternalPath('/vagas/acme/dev/12', locale, code)).toBe(`/${segment}/acme/dev/12`)
    expect(localizeInternalPath('/empresa/vagas', locale, code)).toBe('/empresa/vagas')
    expect(decidePublicRoute('/vagas', locale, code)).toEqual(segment === 'vagas' ? null : { kind: 'redirect', publicPath: `/${segment}` })
    expect(decidePublicRoute(`/${segment}`, locale, code)).toEqual(segment === 'vagas' ? null : { kind: 'rewrite', internalPath: '/vagas' })
    const messages = messagesFor({ locale, country_code: code })
    expect(messages['nav.jobs']).toBe(label)
    current.country = code.toLowerCase()
    const html = renderToStaticMarkup(createElement(I18nProvider, { country: code, locale, messages, children: createElement(RegionalLink, { href: '/vagas?q=erp#results' }, label) }))
    expect(html).toContain(`href="${site.url_prefix}/${segment}?q=erp#results"`)
    const xml = regionalSitemapXml(site, [job], [])
    expect(xml).toContain(`<loc>https://jobs.portalerp.com${site.url_prefix}/${segment}</loc>`)
    expect(xml).toContain(`<loc>https://jobs.portalerp.com${detail}</loc>`)
    if (segment !== legacy(locale)) expect(xml).not.toContain(`${site.url_prefix}/${legacy(locale)}`)
    if (segment !== 'vagas') expect(xml).not.toContain(`${site.url_prefix}/vagas`)
  })
  it('país prevalece sobre idioma/locale e o contrato de dois argumentos permanece compatível', () => {
    expect(Object.keys(JOB_SEGMENTS)).toHaveLength(12)
    expect(localizedSegment('vagas', 'es-MX', 'BR')).toBe('vagas')
    expect(localizedSegment('vagas', 'es-MX', 'ES')).toBe('ofertas-de-empleo')
    expect(jobCollection('es-MX', 'PT')).toBe('ofertas-de-emprego')
    expect(publicJobPath(job, { locale: 'es-MX', url_prefix: '/br' })).toBe('/br/vagas/acme/dev/12')
    expect(localizeInternalPath('/vagas?q=x', 'es')).toBe('/vacantes?q=x')
  })
  it('hreflang/canonical da listagem usam somente URLs nacionais e mantêm noindex nos filtros', async () => {
    resolver.getActiveSites.mockResolvedValue(sites)
    const languages = Object.fromEntries(cases.map(([code, locale, segment]) => [locale, `https://jobs.portalerp.com/${code.toLowerCase()}/${segment}`]))
    for (const site of sites) {
      resolver.getSiteContext.mockResolvedValue({ site, locale: site.locale })
      const metadata = await pageMetadata({}, '/vagas', site.code.toLowerCase())
      expect(metadata.alternates?.languages).toEqual(languages)
      expect(metadata.alternates?.canonical).toBe(languages[site.locale])
      expect(metadata.openGraph).toMatchObject({ url: languages[site.locale] })
    }
    const es = makeSite('ES', 'es-ES')
    resolver.getSiteContext.mockResolvedValue({ site: es, locale: es.locale })
    const filtered = await pageMetadata({}, '/vagas', 'es', { q: 'erp', page: '2' })
    expect(filtered.alternates?.canonical).toBe('https://jobs.portalerp.com/es/ofertas-de-empleo?page=2')
    expect(filtered.alternates?.languages).toBeUndefined()
    expect(filtered.robots).toEqual({ index: false, follow: true })
  })
  it('os catálogos base, blocos MX/CO e todas as linhas legais são byte-idênticos a ac8d911', () => {
    const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex')
    const source = readFileSync(new URL('../i18n/messages/overrides.ts', import.meta.url), 'utf8')
    expect(hash(source.match(/  MX: \{\n[\s\S]*?\n  \},/)![0])).toBe('1e17e557be0314849c927f6466bf44d8e99faea7d2ef32ac68312244afe9b573')
    expect(hash(source.match(/  CO: \{\n[\s\S]*?\n  \},/)![0])).toBe('7ddf573e266ba4d7b04fd9a771c727723e84d7b5d9065f7daaff4d4dc51b569d')
    expect(hash(source.split('\n').filter(line => /^\s*'(privacy\.|terms\.)/.test(line)).join('\n'))).toBe('08feba86de8f592fd7842c6b5722d54a374f53c9e4c88430cbb4ba64164f594e')
    for (const [file, checksum] of [['pt-BR.ts', '9e9eb3512c6ef4037e1b0cb3bfff35f67a9b32629efd96889af380649c9e2295'], ['es.ts', 'dd7070088ed19a33eabf2abcc7c840084376e1baab72a658f19c87f51bccf715'], ['pt-PT.ts', '6e9d0d8ab786687e1888b1c779516220ab4d5d01d7a3fccf929167e2559a9014']]) {
      expect(hash(readFileSync(new URL(`../i18n/messages/${file}`, import.meta.url)))).toBe(checksum)
    }
    expect(messagesFor({ locale: 'pt-BR', country_code: 'BR' })).toEqual(ptBR)
  })
  it.each(cases)('%s: página 404 aponta para a listagem canônica', async (code, locale, segment) => {
    const html = await notFoundResponse(`/${code.toLowerCase()}`, locale).text()
    expect(html).toContain(`href="/${code.toLowerCase()}/${segment}"`)
  })
})

describe('proxy de listagem/detalhe por país com contextos sintéticos, sem ativar sites', () => {
  it.each(cases)('%s: rota canônica reescreve somente o índice; aliases de idioma/interno têm 301 com query intacta', async (code, locale, segment) => {
    const site = makeSite(code, locale)
    const index = `${site.url_prefix}/${segment}`
    mockFetch(site)
    const canonical = await proxy(new NextRequest(`https://jobs.portalerp.com${index}?q=erp`))
    expect(canonical.status).toBe(200)
    expect(canonical.headers.get('location')).toBeNull()
    expect(canonical.headers.get('x-middleware-rewrite')).toBeNull()
    expect(canonical.headers.get('x-middleware-request-x-next-regional-rewrite')).toBe(segment !== 'vagas' ? 'vagas' : null)
    expect(canonical.headers.get('x-middleware-next')).toBe('1')
    for (const alias of new Set(['vagas', legacy(locale)])) {
      if (alias === segment) continue
      for (const suffix of ['', '/']) {
        const fetcher = mockFetch(site)
        const result = await proxy(new NextRequest(`https://jobs.portalerp.com${site.url_prefix}/${alias}${suffix}?q=erp&utm_source=a`))
        expect(result.status).toBe(301)
        expect(result.headers.get('location')).toBe(`https://jobs.portalerp.com${index}?q=erp&utm_source=a`)
        expect(fetcher).toHaveBeenCalledTimes(1)
      }
    }
  })
  it.each(cases)('%s: detalhe exato é servido; aliases recebem 301 somente após validar a entidade, inclusive HEAD', async (code, locale, segment) => {
    const site = makeSite(code, locale)
    const target = `${site.url_prefix}/${segment}/acme/dev/12`
    for (const method of ['GET', 'HEAD']) {
      mockFetch(site)
      const canonical = await proxy(new NextRequest(`https://jobs.portalerp.com${target}?x=1`, { method }))
      expect(canonical.status).toBe(200)
      expect(canonical.headers.get('location')).toBeNull()
      expect(canonical.headers.get('x-middleware-next')).toBe('1')
      for (const alias of new Set(['vagas', legacy(locale)])) {
        if (alias === segment) continue
        const fetcher = mockFetch(site)
        const result = await proxy(new NextRequest(`https://jobs.portalerp.com${site.url_prefix}/${alias}/acme/dev/12?x=%26%3C`, { method }))
        expect(result.status).toBe(301)
        expect(result.headers.get('location')).toBe(`${target}?x=%26%3C`)
        expect(fetcher).toHaveBeenCalledTimes(2)
      }
    }
  })
  it('ES: aliases não legitimam slugs errados, barra final, zeros, confidencialidade ou entidade de outro país', async () => {
    const site = makeSite('ES', 'es-ES')
    for (const data of [job, { ...job, is_active: false }, { ...job, site_id: 2 }, { ...job, is_company_hidden: true }]) {
      for (const tail of ['wrong/dev/12', 'acme/wrong/12', 'acme/dev/12/', 'acme/dev/012']) {
        mockFetch(site, data)
        const result = await proxy(new NextRequest(`https://jobs.portalerp.com/es/vacantes/${tail}`))
        expect(result.status).toBe(404)
        expect(result.headers.get('location')).toBeNull()
      }
    }
    mockFetch(site, { ...job, is_active: false })
    expect((await proxy(new NextRequest('https://jobs.portalerp.com/es/vacantes/acme/dev/12'))).status).toBe(404)
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      const fetcher = mockFetch(site)
      const result = await proxy(new NextRequest('https://jobs.portalerp.com/es/vacantes/acme/dev/12', { method }))
      expect(result.status).toBe(405)
      expect(result.headers.get('allow')).toBe('GET, HEAD')
      expect(result.headers.get('location')).toBeNull()
      expect(fetcher).toHaveBeenCalledTimes(1)
    }
  })
  it.each([['es', 'ofertas-de-empleo'], ['pt', 'ofertas-de-emprego'], ['ar', 'empleos'], ['cl', 'empleos'], ['us', 'jobs']])('entrada /vagas usa diretamente a coleção do país padrão %s', async (country, segment) => {
    vi.stubEnv('NEXT_DEFAULT_COUNTRY', country)
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher)
    const result = await proxy(new NextRequest('https://jobs.portalerp.com/vagas?q=erp'))
    expect(result.status).toBe(301)
    expect(result.headers.get('location')).toBe(`https://jobs.portalerp.com/${country}/${segment}?q=erp`)
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('país inativo é bloqueado antes dos aliases e de qualquer busca de vaga', async () => {
    const fetcher = mockFetch({ ...makeSite('ES', 'es-ES'), is_active: false })
    const result = await proxy(new NextRequest('https://jobs.portalerp.com/es/vacantes/acme/dev/12'))
    expect(result.status).toBe(404)
    expect(result.headers.get('location')).toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
