import type { Metadata } from 'next'
import { CompanyRegisterForm } from '@/components/company/CompanyRegisterForm'
import { getSiteContext } from '@/lib/site-resolver.server'
import { taxIdProps } from '@/i18n/tax-id'
export const metadata: Metadata = { title: 'Cadastro de empresa', robots: { index: false, follow: false } }
export default async function CompanyRegisterPage({ params }: { params: Promise<{ country: string }> }) {
  const { site } = await getSiteContext((await params).country)
  return <CompanyRegisterForm {...taxIdProps(site)} />
}
