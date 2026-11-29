import { getSitemapInventory } from '@/lib/api'
import { getSiteContext } from '@/lib/site-resolver.server'
import { publicCompany, publicJob, regionalSitemapXml, type SitemapEntity } from '@/lib/regional-sitemap'
import { assertPublicRegionalCompany, canonicalCompanyId, validPublicCompanySlug } from '@/lib/public-company-url'
export const dynamic = 'force-dynamic'
const FRESH_MS = 10 * 60 * 1000
const STALE_MS = 6 * 60 * 60 * 1000
const cache = new Map<string, { at: number; xml: string }>()
const building = new Map<string, Promise<string>>()
const HEADERS = { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=300' }
async function build(country: string): Promise<string> {
  const context = await getSiteContext(country)
  // One light inventory request (ids + public slugs only). Visibility rules are applied
  // by the API with the same predicates as the public listings.
  const inventory = await getSitemapInventory({ country, context })
  if (!Array.isArray(inventory?.jobs) || !Array.isArray(inventory?.companies)) throw new Error('Invalid sitemap inventory')
  const jobs = (inventory.jobs as SitemapEntity[]).map(job => ({ ...job, is_active: true, status: 'active' })).filter(job => publicJob(job))
  const companies: SitemapEntity[] = []
  for (const item of inventory.companies as SitemapEntity[]) {
    const id = canonicalCompanyId(item.id)
    if (!validPublicCompanySlug(item.public_profile_slug)) throw new Error('Invalid public company slug snapshot')
    const company = { ...item, is_active: true, status: 'approved', site_id: context.site.id as number, site_code: context.site.code }
    if (!publicCompany(company)) continue
    assertPublicRegionalCompany(company, context.site, id)
    companies.push(company)
  }
  return regionalSitemapXml(context.site, jobs, companies)
}
function refresh(country: string): Promise<string> {
  const running = building.get(country)
  if (running) return running
  const task = build(country).then(xml => { cache.set(country, { at: Date.now(), xml }); return xml }).finally(() => building.delete(country))
  building.set(country, task)
  return task
}
export async function GET(_request: Request, { params }: { params: Promise<{ country: string }> }) {
  const { country } = await params
  const hit = cache.get(country)
  try {
    if (hit && Date.now() - hit.at < FRESH_MS) return new Response(hit.xml, { headers: HEADERS })
    // Stale-while-revalidate: serve the last good copy if a rebuild fails or is slow.
    if (hit && Date.now() - hit.at < STALE_MS) {
      refresh(country).catch(() => undefined)
      return new Response(hit.xml, { headers: HEADERS })
    }
    return new Response(await refresh(country), { headers: HEADERS })
  } catch {
    return new Response('Sitemap inventory unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } })
  }
}
