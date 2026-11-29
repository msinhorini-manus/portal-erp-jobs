import { getSiteContext } from '@/lib/site-resolver.server'
import type { Metadata } from 'next'
import { getT } from '@/i18n'

import { CompanyShell } from '@/components/company/CompanyShell'
import { CompanyUsers } from '@/components/company/CompanyUsers'
import { requireCompanySession } from '@/lib/company-page.server'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.form.users'), robots: { index: false, follow: false } }
}
export default async function CompanyUsersPage() { await requireCompanySession('/empresa/usuarios'); return <CompanyShell><CompanyUsers /></CompanyShell> }
