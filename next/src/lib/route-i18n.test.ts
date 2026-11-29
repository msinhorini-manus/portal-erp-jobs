import { describe, expect, it, vi } from 'vitest'
const resolver = vi.hoisted(() => ({ getSiteContext: vi.fn(), getActiveSites: vi.fn() }))
vi.mock('./site-resolver.server', () => resolver)
import { decidePublicRoute, internalSegment, isTranslatablePublicPath, localizeInternalPath, localizedSegment } from './route-i18n'
import { regionalHref } from './regional-routes'
import { regionalSitemapXml } from './regional-sitemap'
import { pageMetadata } from './regional-seo.server'
import type { RegionalSite } from './site'

const mk = (code: string, locale: string, extra: Partial<RegionalSite> = {}): RegionalSite => ({ id: 1, code, name: code, country_code: code, locale, currency_code: 'USD', timezone: 'UTC', canonical_origin: 'https://jobs.portalerp.com', url_prefix: `/${code.toLowerCase()}`, is_active: true, ...extra })
const br = mk('BR', 'pt-BR'), mx = mk('MX', 'es-MX'), us = mk('US', 'en-US'), pt = mk('PT', 'pt-PT')

describe('rotas públicas traduzidas', () => {
  it('Brasil mantém caminhos; Portugal localiza somente a coleção de ofertas', () => {
    for (const s of [br, pt]) {
      expect(regionalHref(s, 'terms')).toBe(`${s.url_prefix}/termos`)
      expect(regionalHref(s, 'jobs.index')).toBe(`${s.url_prefix}/${s.code === 'PT' ? 'ofertas-de-emprego' : 'vagas'}`)
      expect(regionalHref(s, 'home')).toBe(s.url_prefix)
    }
    expect(decidePublicRoute('/termos', 'pt-BR')).toBeNull()
    expect(decidePublicRoute('/vagas', 'pt-PT')).toEqual({ kind: 'redirect', publicPath: '/ofertas-de-emprego' })
  })
  it('es e en têm segmento próprio; painéis e login não são traduzidos', () => {
    expect(regionalHref(mx, 'terms')).toBe('/mx/terminos')
    expect(regionalHref(mx, 'jobs.index')).toBe('/mx/vacantes')
    expect(regionalHref(us, 'privacy')).toBe('/us/privacy')
    expect(regionalHref(us, 'companies.index')).toBe('/us/companies')
    expect(regionalHref(mx, 'candidate.login')).toBe('/mx/candidato/login')
    expect(regionalHref(us, 'company.dashboard')).toBe('/us/empresa/dashboard')
    expect(localizeInternalPath('/vagas?page=2', 'es-AR')).toBe('/empleos?page=2')
    expect(localizeInternalPath('/candidato/login', 'en-US')).toBe('/candidato/login')
  })
  it('proxy: reescreve o público para a pasta interna e redireciona o interno em português', () => {
    expect(decidePublicRoute('/terminos', 'es-MX')).toEqual({ kind: 'rewrite', internalPath: '/termos' })
    expect(decidePublicRoute('/terms/', 'en-US')).toEqual({ kind: 'rewrite', internalPath: '/termos' })
    expect(decidePublicRoute('/termos', 'es-MX')).toEqual({ kind: 'redirect', publicPath: '/terminos' })
    expect(decidePublicRoute('/vagas', 'en-US')).toEqual({ kind: 'redirect', publicPath: '/jobs' })
    expect(decidePublicRoute('/areas', 'es-MX')).toBeNull()
    expect(decidePublicRoute('/vacantes/acme/dev/1', 'es-MX')).toBeNull()
    expect(decidePublicRoute('/terms', 'es-MX')).toBeNull()
    expect(internalSegment('about', 'en-US')).toBe('sobre')
    expect(localizedSegment('desconhecida', 'en-US')).toBe('desconhecida')
    expect(isTranslatablePublicPath('/vagas/12')).toBe(false)
    expect(isTranslatablePublicPath('/')).toBe(true)
  })
  it('sitemap em espanhol usa rotas e coleções do idioma', () => {
    const xml = regionalSitemapXml(mx, [{ id: 3, public_company_slug: 'acme', public_title_slug: 'dev' }], [])
    for (const u of ['/mx/vacantes', '/mx/terminos', '/mx/privacidad', '/mx/nosotros', '/mx/contacto', '/mx/contenido', '/mx/vacantes/acme/dev/3']) expect(xml).toContain(`https://jobs.portalerp.com${u}<`)
    expect(xml).not.toContain('/mx/termos')
    const brXml = regionalSitemapXml(br, [], [])
    expect(brXml).toContain('https://jobs.portalerp.com/br/termos<')
    expect(brXml).toContain('<loc>https://jobs.portalerp.com/br</loc>')
  })
})

describe('hreflang', () => {
  it('só anuncia países ativos e traduz o caminho de cada um', async () => {
    resolver.getSiteContext.mockResolvedValue({ site: br, locale: br.locale })
    resolver.getActiveSites.mockResolvedValue([br, mx, us, mk('AR', 'es-AR', { is_active: false })])
    const m = await pageMetadata({}, '/termos', 'br')
    expect(m.alternates?.canonical).toBe('https://jobs.portalerp.com/br/termos')
    expect(m.alternates?.languages).toEqual({ 'pt-BR': 'https://jobs.portalerp.com/br/termos', 'es-MX': 'https://jobs.portalerp.com/mx/terminos', 'en-US': 'https://jobs.portalerp.com/us/terms' })
    resolver.getSiteContext.mockResolvedValue({ site: mx, locale: mx.locale })
    expect((await pageMetadata({}, '/termos', 'mx')).alternates?.canonical).toBe('https://jobs.portalerp.com/mx/terminos')
  })
  it('sem hreflang quando há uma única versão, em filtros, em detalhes ou se a lista falhar', async () => {
    resolver.getSiteContext.mockResolvedValue({ site: br, locale: br.locale })
    resolver.getActiveSites.mockResolvedValue([br])
    expect((await pageMetadata({}, '/termos', 'br')).alternates?.languages).toBeUndefined()
    resolver.getActiveSites.mockResolvedValue([br, mx])
    expect((await pageMetadata({}, '/vagas', 'br', { q: 'erp' })).alternates?.languages).toBeUndefined()
    expect((await pageMetadata({}, '/vagas/12', 'br')).alternates?.languages).toBeUndefined()
    resolver.getActiveSites.mockRejectedValue(new Error('falhou'))
    expect((await pageMetadata({}, '/termos', 'br')).alternates?.languages).toBeUndefined()
  })
})
