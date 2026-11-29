import type { Metadata } from 'next'
import { getT } from '@/i18n'
import { CompanyRegisterForm } from '@/components/company/CompanyRegisterForm'
import { getSiteContext } from '@/lib/site-resolver.server'
import { taxIdProps } from '@/i18n/tax-id'
export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.companyRegister'), robots: { index: false, follow: false } }
}
export default async function CompanyRegisterPage({ params }: { params: Promise<{ country: string }> }) {
  const { site } = await getSiteContext((await params).country)
  return <CompanyRegisterForm {...taxIdProps(site)} />
}
