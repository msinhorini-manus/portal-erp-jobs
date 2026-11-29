import { getSiteContext } from '@/lib/site-resolver.server'
import type { Metadata } from 'next'
import { getT } from '@/i18n'

import { CompanyJobForm } from '@/components/company/CompanyJobForm'
import { CompanyShell } from '@/components/company/CompanyShell'
import { requireCompanySession } from '@/lib/company-page.server'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.form.newJob'), robots: { index: false, follow: false } }
}
export default async function NewCompanyJobPage() { await requireCompanySession('/empresa/vagas/nova'); return <CompanyShell><CompanyJobForm /></CompanyShell> }
