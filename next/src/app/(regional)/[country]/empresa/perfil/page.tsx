import type { Metadata } from 'next'
import { getT } from '@/i18n'
import { CompanyProfileForm } from '@/components/company/CompanyProfileForm'
import { CompanyShell } from '@/components/company/CompanyShell'
import { requireCompanySession } from '@/lib/company-page.server'
import { getSiteContext } from '@/lib/site-resolver.server'
export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.form.profile'), robots: { index: false, follow: false } }
}
export default async function CompanyProfilePage() {
  await requireCompanySession('/empresa/perfil')
  return <CompanyShell><CompanyProfileForm /></CompanyShell>
}
