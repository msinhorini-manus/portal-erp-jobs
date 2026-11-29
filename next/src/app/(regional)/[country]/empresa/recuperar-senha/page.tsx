import type { Metadata } from 'next'
import { getT } from '@/i18n'
import { getSiteContext } from '@/lib/site-resolver.server'

import { CompanyForgotPassword } from '@/components/company/CompanyForgotPassword'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.companyForgot'), robots: { index: false, follow: false } }
}
export default function CompanyForgotPasswordPage() { return <CompanyForgotPassword /> }
