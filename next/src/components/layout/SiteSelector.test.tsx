import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { getT } from '@/i18n'
import { candidateFetch } from '@/lib/candidate-client'
import { getSelectableSites, type RegionalSite } from '@/lib/site'
import { SiteSelector } from './SiteSelector'

const state = vi.hoisted(() => ({ locale: 'pt-BR', country_code: 'BR' }))
vi.stubGlobal('React', React)
vi.mock('@/i18n/client', () => ({ useT: () => getT(state) }))
vi.mock('@/lib/candidate-client', () => ({ candidateFetch: vi.fn() }))

const makeSite = (code: string, name: string, locale: string): RegionalSite => ({
  code, name, locale, country_code: code, currency_code: 'USD', timezone: 'UTC',
  canonical_origin: 'https://jobs.example.test', url_prefix: `/${code.toLowerCase()}`, is_active: true,
})
const br = makeSite('BR', 'Brasil', 'pt-BR')
const mx = makeSite('MX', 'México', 'es-MX')
const ca = makeSite('CA', 'Canada (backend name)', 'en-CA')
const sites = [br, mx, ca]
const assign = vi.fn()
const change = async (code: string, currentSite = br, choices = sites) => {
  const label = SiteSelector({ currentSite, sites: choices, compact: true })
  await label.props.children[1].props.onChange({ target: { value: code } })
}

beforeEach(() => {
  state.locale = 'pt-BR'; state.country_code = 'BR'
  vi.mocked(candidateFetch).mockReset()
  assign.mockReset()
  vi.stubGlobal('window', { location: { assign } })
})
afterEach(() => { vi.unstubAllGlobals(); vi.stubGlobal('React', React) })

describe('SiteSelector compact presentation', () => {
  it.each([
    ['pt-BR', 'BR', 'País'], ['es-MX', 'MX', 'País'], ['en-CA', 'CA', 'Country'],
  ])('uses the %s label visibly and the native select accessible name', (locale, country_code, label) => {
    Object.assign(state, { locale, country_code })
    const html = renderToStaticMarkup(<SiteSelector currentSite={br} sites={sites} compact />)
    expect(html).toContain(`>${label}</span>`)
    expect(html).toContain(`<select aria-label="${label}"`)
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('lucide-globe')
    for (const token of ['min-h-11', 'min-w-0', 'flex-1', 'focus:ring-2', 'focus:ring-portal-orange', 'bg-portal-dark']) expect(html).toContain(token)
    expect(html).not.toContain('sr-only')
  })

  it('uses only backend names and choices after the existing public-availability filter', async () => {
    const inactive = { ...mx, is_active: false }
    const noOrigin = { ...makeSite('PT', 'Portugal', 'pt-PT'), canonical_origin: null }
    const choices = getSelectableSites([br, ca, inactive, noOrigin])
    const html = renderToStaticMarkup(<SiteSelector currentSite={br} sites={choices} compact />)
    expect(html).toContain('Canada (backend name)')
    expect(html).not.toContain('México')
    expect(html).not.toContain('Portugal')
    expect(html.match(/<option\b/g)).toHaveLength(2)
    await change('MX', br, choices)
    expect(candidateFetch).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  })

  it('keeps one available country readable but disabled', () => {
    const html = renderToStaticMarkup(<SiteSelector currentSite={br} sites={[br]} compact />)
    expect(html).toContain('disabled=""')
    expect(html).toContain('selected="">Brasil</option>')
  })
})

describe('SiteSelector candidate switch (mocked)', () => {
  it.each(['BR', 'missing'])('does nothing for the current or unknown site: %s', async (code) => {
    await change(code)
    expect(candidateFetch).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  })

  it('posts the selected backend code and preserves an existing candidate session', async () => {
    vi.mocked(candidateFetch).mockResolvedValue({ consent_required: false })
    await change('CA')
    expect(candidateFetch).toHaveBeenCalledWith('/bff/candidate-switch/ca', { method: 'POST', body: '{}' })
    expect(assign).toHaveBeenCalledWith('https://jobs.example.test/ca')
  })

  it('routes to candidate consent when consent_required is returned', async () => {
    vi.mocked(candidateFetch).mockResolvedValue({ consent_required: true })
    await change('MX')
    expect(assign).toHaveBeenCalledWith('https://jobs.example.test/mx/candidato/dashboard?consent=1')
  })

  it('keeps anonymous navigation after a candidate request failure', async () => {
    vi.mocked(candidateFetch).mockRejectedValue(new Error('No candidate session'))
    await change('MX')
    expect(assign).toHaveBeenCalledWith('https://jobs.example.test/mx')
  })
})
