import Link from '@/components/RegionalLink'
import { EmployerLogo } from '@/components/EmployerLogo'
import { MemberBadge } from '@/components/MemberBadge'
import { publicJobPath } from '@/lib/public-job-url'
import { recentJobCompanyPath, recentJobPublication, selectRecentJobs, type RecentJob } from '@/lib/recent-jobs'
import type { RegionalSite } from '@/lib/site'
import { getT } from '@/i18n'


export function RecentJobs({ jobs, site }: { jobs: readonly RecentJob[]; site: RegionalSite }) {
  const recentJobs = selectRecentJobs(jobs, site)
  const t = getT(site)
  const modalityKeys = ['remote', 'hybrid', 'onsite']
  const contractKeys = ['clt', 'pj', 'freelance', 'internship', 'temporary', 'contract', 'contractor', 'part_time']

  return (
    <section className="bg-white py-8 sm:py-10" aria-labelledby="recent-jobs-heading">
      <div className="container mx-auto px-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 id="recent-jobs-heading" className="font-display text-2xl font-extrabold tracking-tight text-portal-dark sm:text-3xl">{t('recent.title')}</h2>
          <Link href="/vagas" className="text-sm font-semibold text-orange-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-portal-orange">{t('recent.all')}</Link>
        </div>

        {recentJobs.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {recentJobs.map(job => {
              const jobPath = publicJobPath(job, site)
              const companyPath = recentJobCompanyPath(job, site)
              const hidden = Boolean(job.is_company_hidden)
              const isMember = job.company_is_member === true && !hidden && Boolean(companyPath)
              const companyName = hidden ? t('job.confidential') : job.company_name || job.company?.company_name || job.company?.name || t('recent.company')
              const location = job.location || [job.city, job.state].filter(Boolean).join(', ')
              const publication = recentJobPublication(job, site)
              const modality = job.work_modality && (modalityKeys.includes(job.work_modality.toLowerCase()) ? t(`modality.${job.work_modality.toLowerCase()}` as 'modality.remote') : job.work_modality)
              const contract = job.contract_type && (contractKeys.includes(job.contract_type.toLowerCase()) ? t(`contract.${job.contract_type.toLowerCase()}` as 'contract.clt') : job.contract_type)

              return (
                <article key={job.id} className={`flex min-w-0 flex-col rounded-xl border bg-white p-4 shadow-sm transition-colors ${isMember ? 'border-portal-dark/30 hover:border-portal-dark/50' : 'border-slate-200 hover:border-portal-orange/40'}`}>
                  {isMember && <div className="-mx-4 -mt-4 mb-3"><MemberBadge isMember={isMember} variant="card" /></div>}
                  <div className="flex items-start gap-2">
                    <EmployerLogo name={hidden ? null : companyName} src={hidden ? null : job.company_logo_url} hidden={hidden} size="mosaic" />
                    <div className="min-w-0 flex-1 break-words pt-1 text-sm font-semibold leading-5 text-slate-600">
                      {companyPath ? <Link href={companyPath} className="hover:text-orange-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-portal-orange">{companyName}</Link> : <span>{companyName}</span>}
                    </div>
                    {publication && <time dateTime={publication.dateTime} title={t('recent.publishedOn', { date: publication.label })} aria-label={t('recent.publishedOn', { date: publication.label })} className="shrink-0 pt-1 text-[11px] leading-5 text-slate-500">{publication.label}</time>}
                  </div>

                  <h3 className="mt-3 break-words font-display text-base font-bold leading-snug text-portal-dark">
                    <Link href={jobPath} className="hover:text-orange-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-portal-orange">{job.title || job.name || t('recent.fallbackTitle')}</Link>
                  </h3>
                  {location && <p className="mt-3 break-words text-sm leading-5 text-slate-600">{location}</p>}
                  <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-4 text-xs leading-5">
                    {(modality || contract) && (
                      <p className="flex min-w-0 flex-wrap gap-1.5">
                        {modality && <span className="rounded-md bg-teal-50 px-2 py-0.5 text-teal-700">{modality}</span>}
                        {contract && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-600">{contract}</span>}
                      </p>
                    )}
                    <Link href={jobPath} aria-label={t('recent.viewAria', { title: job.title || job.name || t('recent.fallbackTitle') })} className="ml-auto shrink-0 font-semibold text-orange-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-portal-orange">{t('recent.view')}</Link>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <p className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">{t('recent.empty')}</p>
        )}
      </div>
    </section>
  )
}
