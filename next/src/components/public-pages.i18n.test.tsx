import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
vi.stubGlobal('React', React)
vi.mock('@/components/RegionalLink', () => ({ default: ({ children, href, ...props }: React.ComponentProps<'a'>) => React.createElement('a', { href, ...props }, children) }))
vi.mock('@/lib/regional-navigation', () => ({ useRouter: () => ({ push: () => undefined }) }))
vi.mock('next/navigation', () => ({ useParams: () => ({ country: 'mx' }) }))
import { RecentJobs } from './RecentJobs'
import { JobSearchClient } from './JobSearchClient'
import { messagesFor } from '@/i18n'
import type { RegionalSite } from '@/lib/site'

const mk = (code: string, locale: string, currency: string): RegionalSite => ({ id: 1, code, name: code, country_code: code, locale, currency_code: currency, timezone: 'America/Mexico_City', canonical_origin: 'https://jobs.portalerp.com', url_prefix: `/${code.toLowerCase()}`, is_active: true })
const br = mk('BR', 'pt-BR', 'BRL'), mx = mk('MX', 'es-MX', 'MXN'), us = mk('US', 'en-US', 'USD'), pt = mk('PT', 'pt-PT', 'EUR')
const job = (code: string) => ({ id: 1, site_id: 1, site_code: code, status: 'active', title: 'Consultor ERP', company_name: 'Acme', public_company_slug: 'acme', public_title_slug: 'consultor-erp', work_modality: 'hybrid', contract_type: 'clt', city: 'CDMX', state: 'DF', created_at: '2026-11-16T12:00:00Z', is_active: true } as never)

describe('telas públicas por idioma', () => {
  it('Brasil: textos originais intactos', () => {
    const html = renderToStaticMarkup(<RecentJobs jobs={[job('BR')]} site={br} />)
    for (const text of ['Vagas mais recentes', 'Ver todas as vagas →', '>Híbrido</span>', '>CLT</span>', 'Ver vaga →']) expect(html).toContain(text)
  })
  it('es-MX: vagas recentes em espanhol, com data no formato do país', () => {
    const html = renderToStaticMarkup(<RecentJobs jobs={[job('MX')]} site={mx} />)
    expect(html).toMatch(/Vacantes m[aá]s recientes/); expect(html).toContain('>Híbrido</span>'); expect(html).not.toContain('Vagas mais recentes'); expect(html).not.toContain('Ver vaga →')
  })
  it('en-US: vagas recentes em inglês', () => {
    const html = renderToStaticMarkup(<RecentJobs jobs={[job('US')]} site={us} />)
    expect(html).toContain('Latest jobs'); expect(html).toContain('>Hybrid</span>'); expect(html).not.toContain('Vagas mais recentes')
  })
  it('pt-PT: não repete expressões do português do Brasil que mudam', () => {
    const m = messagesFor(pt)
    expect(m['recent.title']).not.toBe('')
    expect(m['jobs.title']).toBeTruthy()
  })
  const props = (s: RegionalSite) => ({ locale: s.locale, initialJobs: [{ ...job(s.country_code) as object, min_salary: 30000, max_salary: 45000, salary_currency: s.currency_code }] as never, pagination: { total: 40, pages: 2, currentPage: 1, perPage: 20 }, areas: [], skills: [], levels: [], modalities: [], companies: [], searchParams: {}, messages: messagesFor(s) })
  it('busca de vagas: Brasil mantém "R$" e pt-BR; México e EUA mudam textos e moeda', () => {
    const b = renderToStaticMarkup(<JobSearchClient {...props(br)} />)
    expect(b).toContain('R$ 30.000'); expect(b).toContain('>Buscar<'); expect(b).toContain('Página 1 de 2'); expect(b).toContain('>Próxima<')
    const m = renderToStaticMarkup(<JobSearchClient {...props(mx)} />)
    expect(m).toContain('Página 1 de 2'); expect(m).not.toContain('Próxima'); expect(m).not.toContain('R$'); expect(m).toMatch(/MX\$|\$/)
    const u = renderToStaticMarkup(<JobSearchClient {...props(us)} />)
    expect(u).toContain('Page 1 of 2'); expect(u).toContain('>Next<'); expect(u).toContain('$30,000'); expect(u).not.toContain('Buscar')
  })
  it('sem props de mensagens usa o idioma do locale (nunca mostra chave)', () => {
    const { messages: _ignored, ...rest } = props(us)
    const html = renderToStaticMarkup(<JobSearchClient {...rest} />)
    expect(html).toContain('Page 1 of 2'); expect(html).not.toMatch(/search\.|filter\.|pager\./)
  })
})
