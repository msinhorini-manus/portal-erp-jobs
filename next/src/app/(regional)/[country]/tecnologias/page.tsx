import { pageMetadata } from '@/lib/regional-seo.server'
import { Metadata } from 'next'
import Link from '@/components/RegionalLink'
import { getSiteContext } from '@/lib/site-resolver.server'
import { getT } from '@/i18n'
import { getSkills } from '@/lib/api'

export default async function TechnologiesPage({ params }: { params: Promise<{ country: string }> }) {
  const { site } = await getSiteContext((await params).country)
  const t = getT(site)
  let technologies: any[] = []

  try {
    technologies = await getSkills()
  } catch (e) {
    console.error('Failed to fetch technologies:', e)
  }

  return (
    <>
      {/* Hero */}
      <section className="bg-gradient-to-r from-portal-dark to-portal-dark-light text-white py-16">
        <div className="container mx-auto px-6">
          <h1 className="text-4xl md:text-5xl font-bold mb-4">{t('tech.title')}</h1>
          <p className="text-xl text-white/90 mb-4">
            {t('tech.lead')}
          </p>
          <div className="flex items-center gap-2 text-lg">
            <div className="w-2 h-2 bg-portal-orange rounded-full"></div>
            <span>{t('tech.count', { n: technologies.length })}</span>
          </div>
        </div>
      </section>

      {/* Grid */}
      <section className="container mx-auto px-6 py-12">
        {technologies.length === 0 ? (
          <p className="text-center text-gray-500 py-12">{t('tech.empty')}</p>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {technologies.map((tech: any) => (
              <Link
                key={tech.id}
                href={`/vagas?tech=${encodeURIComponent(tech.name)}`}
                className="bg-white rounded-lg shadow-sm hover:shadow-md transition-all p-4 border border-gray-100 hover:border-portal-orange text-center group"
              >
                <h3 className="font-semibold text-portal-dark group-hover:text-portal-orange transition-colors">
                  {tech.name}
                </h3>
                {tech.category && (
                  <p className="text-gray-500 text-xs mt-1">{tech.category}</p>
                )}
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  )
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ country: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { country } = await params
  const { site } = await getSiteContext(country)
  const t = getT(site)
  return pageMetadata({ title: t('tech.title'), description: t('tech.meta') }, '/tecnologias', country, await searchParams)
}
