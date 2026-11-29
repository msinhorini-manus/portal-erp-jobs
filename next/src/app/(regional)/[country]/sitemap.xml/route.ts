import { getCompanies, getJobs } from '@/lib/api'
import { getSiteContext } from '@/lib/site-resolver.server'
import { collectAll, publicCompany, publicJob, regionalSitemapXml, type SitemapEntity } from '@/lib/regional-sitemap'
import { assertPublicRegionalCompany, canonicalCompanyId, validPublicCompanySlug } from '@/lib/public-company-url'
export const dynamic = 'force-dynamic'
export async function GET(_request: Request, { params }: { params: Promise<{ country: string }> }) {
  const { country } = await params
  const context = await getSiteContext(country)
  try {
    const options = { country, context, cache: 'no-store' as const }
    const [jobs, companies] = await Promise.all([
      collectAll<SitemapEntity>(page => getJobs({ page: String(page), per_page: '100' }, options), 'jobs'),
      collectAll<SitemapEntity>(page => getCompanies({ page: String(page), per_page: '100' }, options), 'companies'),
    ])
    // The list DTOs already carry status, expiry, site and public slugs. The
    // inventory is validated from the lists only (no per-item detail request), so
    // the sitemap answers in a few seconds instead of exceeding the 60 s proxy limit.
    const publicJobs = jobs.filter(job => publicJob(job))
    const publicCompanies: SitemapEntity[] = []
    for (const company of companies) {
      const id = canonicalCompanyId(company.id)
      const slug = company.public_profile_slug
      if (!validPublicCompanySlug(slug)) throw new Error('Invalid public company slug snapshot')
      if (!publicCompany(company)) continue
      assertPublicRegionalCompany(company, context.site, id)
      publicCompanies.push(company)
    }
    return new Response(regionalSitemapXml(context.site, publicJobs, publicCompanies), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' } })
  } catch {
    return new Response('Sitemap inventory unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } })
  }
}
