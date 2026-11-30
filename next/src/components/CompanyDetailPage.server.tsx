import { publicJobPath } from '@/lib/public-job-url'
import { publicJob } from '@/lib/regional-sitemap'
import { Metadata } from 'next'
import Link from '@/components/RegionalLink'
import { notFound } from 'next/navigation'
import { EmployerLogo } from '@/components/EmployerLogo'
import { MemberBadge } from '@/components/MemberBadge'
import { ApiError, getCompanyBySlug } from '@/lib/api'
import { Building2, MapPin, Users, Globe, Mail, Phone, ArrowLeft, Briefcase } from 'lucide-react'
import { getSiteContext } from '@/lib/site-resolver.server'
import { safeEmployerLogo } from '@/lib/employer-logo'
import { openGraphLocale } from '@/lib/site'
import { getT } from '@/i18n'
import { assertPublicRegionalCompany, canonicalCompanyId, companyCollection, publicCompanyCanonical, publicCompanyPath, validPublicCompanySlug } from '@/lib/public-company-url'

type Props = { params: Promise<{ country: string; collection: string; companySlug: string }> }
async function loadPublicCompany(params: Props['params']) {
  const { country, collection, companySlug } = await params
  if (!/^[a-z]{2}$/.test(country) || !validPublicCompanySlug(companySlug)) notFound()
  const context = await getSiteContext(country)
  if (!context.site.is_active || context.locale !== context.site.locale || context.site.country_code.toLowerCase() !== country || context.site.url_prefix !== `/${country}` || collection !== companyCollection(context.site.locale)) notFound()
  let company: any
  try { company = await getCompanyBySlug(companySlug, { country, context, cache: 'no-store' }) } catch (error) {
    if (error instanceof ApiError && [400, 401, 403, 404].includes(error.status)) notFound()
    throw error // Upstream 5xx/transport outages must not become successful 404s.
  }
  try { assertPublicRegionalCompany(company, context.site, canonicalCompanyId(company?.id)) } catch { notFound() }
  const requested = `${context.site.url_prefix}/${collection}/${companySlug}`
  if (company.public_profile_slug !== companySlug || requested !== publicCompanyPath(company, context.site)) notFound()
  return { company: { ...company, jobs: company.jobs?.filter((job: any) => publicJob(job) && !job.is_company_hidden && (job.site_id == null || job.site_id === company.site_id) && (job.site_code == null || job.site_code === context.site.code)) }, site: context.site }
}
const missingMetadata: Metadata = { title: 'Empresa não encontrada', robots: { index: false, follow: false } }
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  let data: Awaited<ReturnType<typeof loadPublicCompany>>
  try { data = await loadPublicCompany(params) } catch (error) {
    if ((error as { digest?: string }).digest === 'NEXT_HTTP_ERROR_FALLBACK;404') return missingMetadata
    throw error
  }
  const { company, site } = data
  const t = getT(site)
  const companyName = company.company_name || company.trade_name || company.name || t('company.fallbackName')
  const canonical = publicCompanyCanonical(company, site)
  return {
    title: t('company.title', { name: companyName }),
    description: company.description?.substring(0, 160) || t('company.metaDesc', { name: companyName }),
    alternates: { canonical },
    openGraph: {
      title: t('company.title', { name: companyName }),
      description: company.description?.substring(0, 160) || t('company.metaDesc', { name: companyName }),
      type: 'website', url: canonical, locale: openGraphLocale(site),
      ...(company.logo_url ? { images: [{ url: company.logo_url }] } : {}),
    },
  }
}
export default async function CompanyDetailPage({ params }: Props) {
  const { company, site } = await loadPublicCompany(params)
  const t = getT(site)
  const canonical = publicCompanyCanonical(company, site)
  const companyName = company.company_name || company.trade_name || company.name || t('company.fallbackName')
  const logo = safeEmployerLogo(company.logo_url)
  const organization = {
    '@context': 'https://schema.org', '@type': 'Organization',
    '@id': `${canonical}#organization`, name: companyName, url: canonical,
    ...(company.website ? { sameAs: company.website } : {}),
    ...(company.logo_url ? { logo: company.logo_url } : {}),
    ...(company.description ? { description: company.description } : {}),
    ...(company.city || company.state ? { address: { '@type': 'PostalAddress', addressLocality: company.city, addressRegion: company.state, addressCountry: site.country_code } } : {}),
  }

  return (
    <div className="bg-gray-50 min-h-screen">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(organization).replace(/</g, '\\u003c') }} />
      {/* Header */}
      <section className="bg-portal-dark text-white py-8">
        <div className="container mx-auto px-6">
          <Link href={`${site.url_prefix}/${companyCollection(site.locale)}`} className="inline-flex items-center gap-2 text-white/70 hover:text-white mb-4 text-sm">
            <ArrowLeft className="w-4 h-4" />
            {t('company.back')}
          </Link>
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 shrink-0 bg-white/10 rounded-xl flex items-center justify-center">
              {company.logo_url ? <EmployerLogo name={companyName} src={logo} size="profile" /> : <Building2 className="w-8 h-8 text-portal-orange" />}
            </div>
            <div className="min-w-0">
              <h1 className="break-words text-3xl font-bold">{companyName}</h1>
              <MemberBadge isMember={company.is_member} />
              <div className="flex flex-wrap items-center gap-4 mt-1 text-white/80">
                {company.sector && <span>{company.sector}</span>}
                {company.city && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-4 h-4" />
                    {company.city}{company.state ? `, ${company.state}` : ''}
                  </span>
                )}
                {company.size && (
                  <span className="flex items-center gap-1">
                    <Users className="w-4 h-4" />
                    {company.size}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Content */}
      <div className="container mx-auto px-6 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main */}
          <div className="lg:col-span-2 space-y-6">
            {/* About */}
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <h2 className="text-xl font-bold text-portal-dark mb-4">{t('company.about')}</h2>
              <p className="text-gray-700 whitespace-pre-wrap">
                {company.description || t('company.noDescription')}
              </p>
            </div>

            {/* Jobs */}
            {company.jobs && company.jobs.length > 0 && (
              <div className="bg-white rounded-xl p-6 shadow-sm">
                <h2 className="text-xl font-bold text-portal-dark mb-4">
                  {t('company.openJobs', { n: company.jobs.length })}
                </h2>
                <div className="space-y-3">
                  {company.jobs.map((job: any) => (
                    <Link
                      key={job.id}
                      href={publicJobPath(job, site)}
                      className="block p-4 border border-gray-100 rounded-lg hover:border-portal-orange/30 hover:bg-gray-50 transition-all"
                    >
                      <h3 className="font-semibold text-portal-dark hover:text-portal-orange">
                        {job.title}
                      </h3>
                      <div className="flex gap-3 mt-1 text-sm text-gray-500">
                        {job.location && <span>{job.location}</span>}
                        {job.contract_type && <span>{job.contract_type}</span>}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Contact Info */}
            <div className="bg-white rounded-xl p-6 shadow-sm">
              <h3 className="font-bold text-portal-dark mb-4">{t('company.info')}</h3>
              <div className="space-y-3 text-sm">
                {company.website && (
                  <a
                    href={company.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 text-portal-orange hover:underline"
                  >
                    <Globe className="w-4 h-4" />
                    {company.website.replace(/^https?:\/\//, '')}
                  </a>
                )}
                {company.email && (
                  <div className="flex items-center gap-2 text-gray-600">
                    <Mail className="w-4 h-4" />
                    {company.email}
                  </div>
                )}
                {company.phone && (
                  <div className="flex items-center gap-2 text-gray-600">
                    <Phone className="w-4 h-4" />
                    {company.phone}
                  </div>
                )}
                {company.founded_year && (
                  <div className="flex items-center gap-2 text-gray-600">
                    <Briefcase className="w-4 h-4" />
                    {t('company.founded', { year: company.founded_year })}
                  </div>
                )}
              </div>
            </div>

            {/* CTA */}
            <div className="bg-portal-orange/10 rounded-xl p-6 border border-portal-orange/20">
              <h3 className="font-bold text-portal-dark mb-2">{t('company.ctaTitle')}</h3>
              <p className="text-gray-600 text-sm mb-4">
                {t('company.ctaBody')}
              </p>
              <Link
                href="/candidato/cadastro"
                className="block text-center bg-portal-orange hover:bg-portal-orange-dark text-white py-2.5 rounded-lg font-medium transition-colors"
              >
                {t('company.ctaButton')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
