import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n/client'
import { messagesFor } from '@/i18n'
import type { RegionalSite } from '@/lib/site'
import { Navbar } from './Navbar'

const state = vi.hoisted(() => ({ menuOpen: false }))
vi.stubGlobal('React', React)
vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useState: () => [state.menuOpen, vi.fn()],
}))
vi.mock('@/components/RegionalLink', () => ({
  default: ({ children, href, ...props }: React.ComponentProps<'a'>) => <a href={href} {...props}>{children}</a>,
}))
vi.mock('next/image', () => ({
  default: ({ priority: _priority, ...props }: React.ComponentProps<'img'> & { priority?: boolean }) => <img {...props} />,
}))

const makeSite = (code: string, name: string, locale: string): RegionalSite => ({
  code, name, locale, country_code: code, currency_code: 'USD', timezone: 'UTC',
  canonical_origin: 'https://jobs.example.test', url_prefix: `/${code.toLowerCase()}`, is_active: true,
})
const sites = [makeSite('BR', 'Brasil', 'pt-BR'), makeSite('MX', 'México', 'es-MX'), makeSite('US', 'United States', 'en-US')]
const render = (site: RegionalSite) => renderToStaticMarkup(
  <I18nProvider messages={messagesFor(site)} country={site.country_code} locale={site.locale}>
    <Navbar currentSite={site} sites={sites} />
  </I18nProvider>,
)

beforeEach(() => { state.menuOpen = false })

describe('Navbar country selector', () => {
  it.each(sites)('keeps $name visible below the brand with the mobile menu closed', (site) => {
    const html = render(site)
    const mobile = html.match(/<div class="pb-3 xl:hidden">([\s\S]*?)<\/div>/)?.[1] || ''
    expect(mobile).toContain(`<select aria-label="${messagesFor(site)['site.country']}"`)
    expect(mobile).toContain(`value="${site.code}" class="text-gray-900" selected="">${site.name}</option>`)
    expect(mobile).toContain('lucide-globe')
    expect(mobile).toContain('border-portal-orange/60')
    expect(mobile).toContain(`>${messagesFor(site)['site.country']}</span>`)
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain(`aria-label="${messagesFor(site)['nav.mobile']}"`)
    expect(html.indexOf('pb-3 xl:hidden')).toBeGreaterThan(html.indexOf('aria-expanded="false"'))
  })

  it('keeps exactly the desktop and mobile instances when the mobile menu opens, never one inside the menu', () => {
    state.menuOpen = true
    const html = render(sites[0])
    expect(html.match(/<select\b/g)).toHaveLength(2)
    expect(html).toContain('aria-expanded="true"')
    const menu = html.match(/<nav[^>]*aria-label="Navegação mobile"[^>]*>([\s\S]*?)<\/nav>/)?.[1]
      ?? html.match(/<nav class="border-t border-white\/10 py-5 xl:hidden"[^>]*>([\s\S]*?)<\/nav>/)?.[1]
    expect(menu).toBeDefined()
    expect(menu).not.toContain('<select')
    expect(menu).toContain('Vagas')
    expect(menu).toContain('/candidato/login')
    expect(menu).toContain('/empresa/login')
  })

  it('preserves the desktop wrapper and original compact-free control styling', () => {
    const html = render(sites[0])
    const desktop = html.match(/<div class="hidden items-center gap-3 xl:flex">([\s\S]*?)<\/div>/)?.[1] || ''
    expect(desktop).toContain('rounded-md border border-white/20 bg-white/10 px-2 py-1.5 text-sm text-white')
    expect(desktop).toContain('/candidato/login')
    expect(desktop).toContain('/empresa/login')
    expect(desktop).not.toContain('lucide-globe')
    expect(desktop).not.toContain('min-h-11')
  })
})
