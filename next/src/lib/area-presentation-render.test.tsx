// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from './__fixtures__/areas-catalog.json'
const state = vi.hoisted(() => ({ locale: 'es-MX', country: 'MX' }))
vi.mock('@/lib/regional-seo.server', () => ({ pageMetadata: () => ({}) }))
vi.mock('@/lib/site-resolver.server', () => ({ getSiteContext: async () => ({ site: {
  code: state.country, country_code: state.country, locale: state.locale,
  canonical_origin: 'https://jobs.portalerp.com', url_prefix: '/' + state.country.toLowerCase(),
  regional_base_url: 'https://jobs.portalerp.com/' + state.country.toLowerCase(),
  currency_code: state.country === 'BR' ? 'BRL' : 'MXN', timezone: 'America/Mexico_City',
  is_active: true,
} }) }))
vi.mock('@/lib/api', () => ({ getAreas: async () => catalog, getJobs: async () => ({ jobs: [] }) }))
// Presentation-only SSR test. RegionalLink's route mapping has its own regression suite.
vi.mock('@/components/RegionalLink', () => ({ default: ({ href, children, ...props }: any) => createElement('a', { ...props, href }, children) }))
vi.mock('@/components/HeroSearch', () => ({ HeroSearch: () => null }))
vi.mock('@/components/RecentJobs', () => ({ RecentJobs: () => null }))
import HomePage from '../app/(regional)/[country]/page'
import AreasPage from '../app/(regional)/[country]/areas/page'

describe('renderização dos componentes de áreas sem alterar filtros', () => {
  it('home MX mostra as nove áreas em espanhol e descrições corrigidas', async () => {
    state.locale = 'es-MX'; state.country = 'MX'
    const html = renderToStaticMarkup(await HomePage())
    const visibleText = html.replace(/<[^>]*>/g, ' ')
    for (const name of ['Administración y Finanzas', 'Consultoría y ERP', 'Datos y Analítica', 'Desarrollo', 'Gestión y Liderazgo', 'Inteligencia Artificial', 'IoT y Automatización']) expect(html).toContain(name)
    for (const word of ['Administrativo &amp; Financeiro', 'Licenças', 'Criptomoedas', 'Dados &amp; Analytics', 'Desenvolvimento', 'Gestão &amp; Liderança', 'Inteligência Artificial', 'Automação', 'Indústria']) expect(visibleText).not.toContain(word)
    expect(html).toContain('licencias'); expect(html).toContain('Criptomonedas'); expect(html).toContain('Industria 4.0')
    for (const area of catalog.slice(0, 9)) expect(html).toContain('/vagas?area=' + encodeURIComponent(area.name))
  })
  it('home BR mantém o texto original de todas as nove áreas', async () => {
    state.locale = 'pt-BR'; state.country = 'BR'
    const html = renderToStaticMarkup(await HomePage())
    for (const area of catalog.slice(0, 9)) {
      expect(html).toContain(area.name.replaceAll('&', '&amp;'))
      expect(html).toContain(area.description)
      expect(html).toContain('/vagas?area=' + encodeURIComponent(area.name))
    }
  })
  it('lista MX usa a mesma projeção para as dezenove áreas', async () => {
    state.locale = 'es-MX'; state.country = 'MX'
    const html = renderToStaticMarkup(await AreasPage())
    for (const name of ['QA y Pruebas', 'Soporte e Infraestructura', 'Capacitación e Implementación', 'Ventas y Preventa', 'Seguridad']) expect(html).toContain(name)
    for (const area of catalog) expect(html).toContain('/vagas?area=' + encodeURIComponent(area.name))
    expect(html).not.toContain('Testes Automatizados'); expect(html).not.toContain('Consultoria Funcional')
  })
})
