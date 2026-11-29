import { getSiteContext } from '@/lib/site-resolver.server'
import type { Metadata } from 'next'
import { getT } from '@/i18n'

import { CompanyInvitationAccept } from '@/components/company/CompanyInvitationAccept'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.form.invitation'), referrer: 'no-referrer', robots: { index: false, follow: false } }
}
export default async function CompanyInvitationPage({ params }: { params: Promise<{ country: string; token: string }> }) {
  const { token } = await params
  return <CompanyInvitationAccept token={token} />
}
