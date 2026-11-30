import type { Metadata } from 'next'
import { getT } from '@/i18n'
import { getSiteContext } from '@/lib/site-resolver.server'

import { CompanyLoginForm } from '@/components/company/CompanyLoginForm'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.companyLogin'), robots: { index: false, follow: false } }
}
export default function CompanyLoginPage() { return <CompanyLoginForm /> }
