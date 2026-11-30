import { getSiteContext } from '@/lib/site-resolver.server'
import type { Metadata } from 'next'
import { getT } from '@/i18n'

import { CompanyCandidateDetail } from '@/components/company/CompanyCandidateDetail'
import { CompanyShell } from '@/components/company/CompanyShell'
import { requireCompanySession } from '@/lib/company-page.server'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.form.candidate'), robots: { index: false, follow: false } }
}
export default async function CompanyCandidatePage({ params }: { params: Promise<{ country: string; id: string }> }) { const { id } = await params; await requireCompanySession(`/empresa/candidatos/${id}`); return <CompanyShell><CompanyCandidateDetail candidateId={id} /></CompanyShell> }
