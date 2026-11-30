import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ getSiteContext: vi.fn(), getJobById: vi.fn(), getCompanyBySlug: vi.fn(), notFound: vi.fn(() => { throw new Error('NEXT_HTTP_ERROR_FALLBACK;404') }), permanentRedirect: vi.fn() }))
vi.stubGlobal('React', React)
vi.mock('@/lib/site-resolver.server', () => ({ getSiteContext: mocks.getSiteContext }))
vi.mock('@/lib/api', () => ({ ApiError: class ApiError extends Error { constructor(public status: number) { super(`API ${status}`) } }, getJobById: mocks.getJobById, getCompanyBySlug: mocks.getCompanyBySlug }))
vi.mock('next/navigation', () => ({ notFound: mocks.notFound, permanentRedirect: mocks.permanentRedirect }))
vi.mock('@/components/RegionalLink', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement('a', { href }, children) }))
vi.mock('@/components/ApplyButton', () => ({ ApplyButton: () => React.createElement('button', null, 'Apply') }))
import JobDetailPage from './JobDetailPage.server'
import CompanyDetailPage from './CompanyDetailPage.server'
import { jobCollection } from '@/lib/public-job-url'
import { companyCollection } from '@/lib/public-company-url'
import { getT } from '@/i18n'
import type { RegionalSite } from '@/lib/site'
const mk = (code: string, locale: string, currency: string): RegionalSite => ({ id: 1, code, name: code, country_code: code, locale, currency_code: currency, timezone: 'UTC', canonical_origin: 'https://jobs.portalerp.com', url_prefix: `/${code.toLowerCase()}`, is_active: true })
const sites: RegionalSite[] = [mk('BR', 'pt-BR', 'BRL'), mk('MX', 'es', 'MXN'), mk('US', 'en', 'USD'), mk('PT', 'pt-PT', 'EUR')]
const ptBR = getT(sites[0])
const esc = (v: string) => v.replace(/'/g, '&#x27;')
const jobKeys = ['job.about', 'job.responsibilities', 'job.salaryRange', 'job.signInToApply', 'job.signIn', 'job.information', 'job.fModality', 'jobpres.modality.remote'] as const
const companyKeys = ['company.about', 'company.ctaTitle', 'company.ctaButton', 'company.back', 'company.info'] as const
beforeEach(() => vi.clearAllMocks())
describe.each(sites)('detail pages in %o', site => {
  const t = getT(site)
  const cc = site.country_code.toLowerCase()
  const ctx = { site, locale: site.locale }
  it('job detail is translated and keeps BR identical', async () => {
    mocks.getSiteContext.mockResolvedValue(ctx)
    mocks.getJobById.mockResolvedValue({ id: 1, site_id: 1, site_code: site.code, title: 'T', company_name: 'C', public_company_slug: 'c', public_title_slug: 't', is_active: true, status: 'active', description: 'D', responsibilities: 'R', created_at: '2026-11-01', work_modality: 'remote', min_salary: 1000, salary_currency: site.currency_code, company: { website: 'https://example.invalid' } })
    const html = renderToStaticMarkup(await JobDetailPage({ params: Promise.resolve({ country: cc, collection: jobCollection(site.locale), companySlug: 'c', titleSlug: 't', id: '1' }) }))
    for (const key of jobKeys) {
      expect(html).toContain(esc(t(key)))
      if (site.code !== 'BR' && !['job.signIn'].includes(key) && t(key) !== ptBR(key)) expect(html).not.toContain(esc(ptBR(key)))
    }
    expect(html).toContain(esc(t('job.publishedOn', { date: '' })).trim().split('{')[0])
    if (site.code !== 'BR') expect(html).not.toContain('"name":"Brasil"')
  })
  it('company detail is translated', async () => {
    mocks.getSiteContext.mockResolvedValue(ctx)
    mocks.getCompanyBySlug.mockResolvedValue({ id: 4, site_id: 1, site_code: site.code, company_name: 'Mega', public_profile_slug: 'mega', status: 'approved', description: 'X', founded_year: 1999, jobs: [{ id: 1, site_id: 1, site_code: site.code, title: 'J', public_company_slug: 'c', public_title_slug: 't', is_active: true, status: 'active' }] })
    const html = renderToStaticMarkup(await CompanyDetailPage({ params: Promise.resolve({ country: cc, collection: companyCollection(site.locale), companySlug: 'mega' }) }))
    for (const key of companyKeys) {
      expect(html).toContain(esc(t(key)))
      if (site.code !== 'BR' && t(key) !== ptBR(key)) expect(html).not.toContain(esc(ptBR(key)))
    }
    expect(html).toContain(esc(t('company.openJobs', { n: 1 })))
    expect(html).toContain(esc(t('company.founded', { year: 1999 })))
  })
})
