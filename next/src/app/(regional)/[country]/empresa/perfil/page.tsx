import type { Metadata } from 'next'
import { CompanyProfileForm } from '@/components/company/CompanyProfileForm'
import { CompanyShell } from '@/components/company/CompanyShell'
import { requireCompanySession } from '@/lib/company-page.server'
import { getSiteContext } from '@/lib/site-resolver.server'
import { taxIdProps } from '@/i18n/tax-id'
export const metadata: Metadata = { title: 'Perfil empresarial', robots: { index: false, follow: false } }
export default async function CompanyProfilePage({ params }: { params: Promise<{ country: string }> }) {
  await requireCompanySession('/empresa/perfil')
  const { site } = await getSiteContext((await params).country)
  return <CompanyShell><CompanyProfileForm {...taxIdProps(site)} /></CompanyShell>
}
