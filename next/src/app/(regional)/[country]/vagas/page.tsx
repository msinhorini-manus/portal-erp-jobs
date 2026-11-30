import { getSiteContext } from '@/lib/site-resolver.server'
import { getT, messagesFor } from '@/i18n'
import { pageMetadata } from '@/lib/regional-seo.server'
import { Metadata } from 'next'
import { getAreas, getJobs, getLevels, getModalities, getSkills } from '@/lib/api'
import { JobSearchClient } from '@/components/JobSearchClient'
import { buildJobApiParams, JobSearchParams } from '@/lib/job-search'

const baseMetadata: Metadata = { alternates: { canonical: '/vagas' } }

const fallbackPage = { jobs: [], total: 0, pages: 0, current_page: 1, per_page: 20 }

export default async function VagasPage({ searchParams }: { searchParams: Promise<JobSearchParams> }) {
  const { site } = await getSiteContext()
  const resolvedSearchParams = await searchParams
  const t = getT(site)
  const apiParams = buildJobApiParams(resolvedSearchParams)

  const [jobsData, areas, skills, levels, modalities, companiesData] = await Promise.all([
    getJobs(apiParams).catch(error => { console.error('Failed to fetch jobs:', error); return fallbackPage }),
    getAreas().catch(error => { console.error('Failed to fetch areas:', error); return [] }),
    getSkills().catch(error => { console.error('Failed to fetch skills:', error); return [] }),
    getLevels().catch(error => { console.error('Failed to fetch levels:', error); return [] }),
    getModalities().catch(error => { console.error('Failed to fetch modalities:', error); return [] }),
    Promise.resolve({ companies: [] }),
  ])

  const pageData = Array.isArray(jobsData)
    ? { ...fallbackPage, jobs: jobsData, total: jobsData.length }
    : { ...fallbackPage, ...jobsData, jobs: jobsData?.jobs || [] }
  const companies = Array.isArray(companiesData) ? companiesData : companiesData?.companies || []

  return (
    <>
      <section className="bg-gradient-to-r from-portal-dark to-portal-dark-light py-12 text-white">
        <div className="container mx-auto px-6">
          <h1 className="mb-2 text-3xl font-bold md:text-4xl">{t('jobs.title')}</h1>
          <p className="text-white/80">{t(pageData.total !== 1 ? 'jobs.foundMany' : 'jobs.foundOne', { n: pageData.total })}</p>
        </div>
      </section>
      <JobSearchClient
        locale={site.locale}
        currency={site.currency_code}
        initialJobs={pageData.jobs}
        pagination={{ total: pageData.total, pages: pageData.pages, currentPage: pageData.current_page, perPage: pageData.per_page }}
        areas={areas}
        skills={skills}
        levels={levels}
        modalities={modalities}
        companies={companies}
        searchParams={resolvedSearchParams}
        messages={messagesFor(site)}
      />
    </>
  )
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ country: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { country } = await params
  const { site } = await getSiteContext(country)
  const m = messagesFor(site)
  return pageMetadata({ ...baseMetadata, title: m['jobs.title'], description: m['jobs.meta'] }, '/vagas', country, await searchParams)
}
