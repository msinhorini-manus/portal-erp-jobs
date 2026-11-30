import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RegionalSite } from './site'
const mocks = vi.hoisted(() => ({ headers: vi.fn(), getSiteContext: vi.fn(), resolveSiteFor: vi.fn(), activeSitesFor: vi.fn(), getJobs: vi.fn(), getCompanies: vi.fn(), getSitemapInventory: vi.fn(), getJobById: vi.fn(), getCompanyBySlug: vi.fn() }))
vi.mock('next/headers', () => ({ headers: mocks.headers }))
vi.mock('./site-resolver.server', () => ({ getSiteContext: mocks.getSiteContext, resolveSiteFor: mocks.resolveSiteFor, activeSitesFor: mocks.activeSitesFor }))
vi.mock('./api', () => ({ ApiError: class ApiError extends Error { constructor(public status: number) { super(`API ${status}`) } }, getJobs: mocks.getJobs, getSitemapInventory: mocks.getSitemapInventory, getCompanies: mocks.getCompanies, getJobById: mocks.getJobById, getCompanyBySlug: mocks.getCompanyBySlug }))
import { ApiError } from './api'
import { GET as regionalGET } from '../app/(regional)/[country]/sitemap.xml/route'
import { GET as globalGET } from '../app/sitemap.xml/route'
import { collectAll, regionalSitemapXml } from './regional-sitemap'

const br: RegionalSite = { id: 1, code: 'BR', name: 'Brasil', country_code: 'BR', locale: 'pt-BR', currency_code: 'BRL', timezone: 'America/Sao_Paulo', canonical_origin: 'https://jobs.portalerp.com', url_prefix: '/br', regional_base_url: 'https://jobs.portalerp.com/br', is_active: true }
const ctx = { site: br, locale: br.locale }
let uniq = 0
const regional = () => regionalGET(new Request('https://jobs.portalerp.com/br/sitemap.xml'), { params: Promise.resolve({ country: 'br' }) })
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('NEXT_DEFAULT_COUNTRY', 'br')
  vi.stubEnv('NEXT_GLOBAL_CANONICAL_ORIGIN', 'https://jobs.portalerp.com')
  mocks.headers.mockResolvedValue(new Headers({ host: 'jobs.portalerp.com' }))
  mocks.getSiteContext.mockResolvedValue({ ...ctx, site: (({ id: _id, ...rest }) => rest)(ctx.site as any) })
  mocks.resolveSiteFor.mockResolvedValue(ctx)
  mocks.activeSitesFor.mockResolvedValue([br])
  mocks.getJobs.mockResolvedValue({ total: 2, pages: 1, jobs: [{ id: 1, status: 'active', is_active: true }, { id: 2, status: 'active', is_active: true }] })
  mocks.getCompanies.mockResolvedValue({ total: 1, pages: 1, companies: [{ id: 1, site_id: 1, site_code: 'BR', status: 'approved', public_profile_slug: 'local-company' }] })
  mocks.getJobById.mockImplementation(async (id: string) => ({ id, status: 'active' }))
  mocks.getCompanyBySlug.mockImplementation(async (slug: string) => ({ id: 1, site_id: 1, status: 'approved', site_code: 'BR', public_profile_slug: slug }))
})
afterEach(() => vi.unstubAllEnvs())
async function unavailable(response: Response, body: string) {
  expect(response.status).toBe(503)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(response.headers.get('Retry-After')).toBe('60')
  expect(await response.text()).toBe(body)
}


const inv = { site_id: 1, site_code: 'BR', total_jobs: 2, total_companies: 1,
  jobs: [{ id: 1, public_company_slug: 'acme', public_title_slug: 'dev', updated_at: '2026-11-01T00:00:00' }, { id: 2, public_company_slug: 'acme', public_title_slug: 'qa' }],
  companies: [{ id: 1, public_profile_slug: 'local-company', updated_at: '2026-11-01T00:00:00' }] }
// Each test uses a fresh module instance so the in-process cache never leaks between tests.
async function freshGET() {
  vi.resetModules()
  const mod = await import('../app/(regional)/[country]/sitemap.xml/route')
  return () => mod.GET(new Request('https://jobs.portalerp.com/br/sitemap.xml'), { params: Promise.resolve({ country: 'br' }) })
}
describe('regional sitemap (light inventory + cache)', () => {
  beforeEach(() => { mocks.getSitemapInventory.mockResolvedValue(inv) })
  it('builds the XML from ONE light inventory request, never from listings or details', async () => {
    const get = await freshGET(); const response = await get(); const xml = await response.text()
    expect(response.status).toBe(200)
    expect(mocks.getSitemapInventory).toHaveBeenCalledTimes(1)
    expect(mocks.getJobs).not.toHaveBeenCalled(); expect(mocks.getCompanies).not.toHaveBeenCalled()
    expect(mocks.getJobById).not.toHaveBeenCalled(); expect(mocks.getCompanyBySlug).not.toHaveBeenCalled()
    expect(xml).toContain('https://jobs.portalerp.com/br/vagas/acme/dev/1'); expect(xml).toContain('https://jobs.portalerp.com/br/empresas/local-company')
    expect(response.headers.get('cache-control')).toContain('s-maxage=300')
  })
  it('serves repeat requests from the cache without calling the API again', async () => {
    const get = await freshGET(); await get(); await get(); await get()
    expect(mocks.getSitemapInventory).toHaveBeenCalledTimes(1)
  })
  it('coalesces concurrent cold requests into a single inventory call', async () => {
    const get = await freshGET(); const all = await Promise.all([get(), get(), get()])
    expect(all.every(r => r.status === 200)).toBe(true); expect(mocks.getSitemapInventory).toHaveBeenCalledTimes(1)
  })
  it('returns 503 (no partial success) when the inventory is unavailable and nothing is cached', async () => {
    mocks.getSitemapInventory.mockRejectedValue(new ApiError(503))
    const get = await freshGET(); const response = await get()
    expect(response.status).toBe(503); expect(response.headers.get('cache-control')).toBe('no-store'); expect(await response.text()).toBe('Sitemap inventory unavailable')
  })
  it('keeps serving the last good copy when a later rebuild fails', async () => {
    vi.useFakeTimers(); try {
      const get = await freshGET(); expect((await get()).status).toBe(200)
      mocks.getSitemapInventory.mockRejectedValue(new ApiError(503)); vi.advanceTimersByTime(11 * 60 * 1000)
      const stale = await get(); expect(stale.status).toBe(200); expect(await stale.text()).toContain('/br/vagas/acme/dev/1')
    } finally { vi.useRealTimers() }
  })
  it('rejects malformed inventory instead of publishing a corrupt XML', async () => {
    for (const bad of [{ ...inv, site_id: undefined }, { jobs: 'x', companies: [] }, { jobs: [], companies: null }, { jobs: [{ id: 'abc', public_company_slug: 'a', public_title_slug: 'b' }], companies: [] },
      { jobs: [], companies: [{ id: 1, public_profile_slug: 'search' }] }, { jobs: [], companies: [{ id: 1, public_profile_slug: null }] }]) {
      mocks.getSitemapInventory.mockResolvedValue(bad as never)
      const get = await freshGET(); expect((await get()).status).toBe(503)
    }
  })
  it('rejects malformed IDs/dates rather than publishing a corrupt XML inventory', () => {
    expect(() => regionalSitemapXml(br, [{ id: 'abc' } as never], [])).toThrow()
    expect(() => regionalSitemapXml(br, [{ id: 1, updated_at: 'not-a-date' } as never], [])).toThrow()
  })
  it('keeps the collectAll helper strict for paginated inventories', async () => {
    await expect(collectAll(async () => ({ total: 5, pages: 1, jobs: [] }), 'jobs')).rejects.toThrow()
    await expect(collectAll(async () => ({ pages: 1001, jobs: [] }), 'jobs')).rejects.toThrow()
  })
})
describe('global sitemap failure handling', () => {
  it('only advertises active routable canonical-origin mappings', async () => {
    mocks.activeSitesFor.mockResolvedValue([br, { ...br, code: 'ZZ', country_code: 'ZZ', url_prefix: '/zz', canonical_origin: 'https://other.invalid', regional_base_url: 'https://other.invalid/zz' }])
    const response = await globalGET()
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<loc>https://jobs.portalerp.com/br/sitemap.xml</loc>')
    expect(mocks.resolveSiteFor).toHaveBeenCalledTimes(2)
  })
  it('fails on inactive/default context outage rather than an empty 200 index', async () => {
    mocks.resolveSiteFor.mockRejectedValue(new Error('default context unavailable'))
    await unavailable(await globalGET(), 'Sitemap index unavailable')
  })
  it('fails on active-site inventory outage or empty mappings', async () => {
    mocks.activeSitesFor.mockRejectedValueOnce(new Error('sites unavailable'))
    await unavailable(await globalGET(), 'Sitemap index unavailable')
    mocks.activeSitesFor.mockResolvedValueOnce([])
    await unavailable(await globalGET(), 'Sitemap index unavailable')
  })
  it('fails when an advertised prefix resolves to a different site instead of publishing ambiguity', async () => {
    mocks.resolveSiteFor.mockResolvedValueOnce(ctx).mockResolvedValueOnce({ ...ctx, site: { ...br, code: 'ZZ' } })
    await unavailable(await globalGET(), 'Sitemap index unavailable')
  })
})
