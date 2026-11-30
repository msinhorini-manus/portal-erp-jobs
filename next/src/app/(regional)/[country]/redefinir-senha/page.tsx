import type { Metadata } from 'next'
import { getT } from '@/i18n'
import { ResetPasswordForm } from '@/components/candidate/ResetPasswordForm'
import { getSiteContext } from '@/lib/site-resolver.server'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.reset'), robots: { index: false, follow: false }, referrer: 'no-referrer' }
}

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; type?: string }> }) {
  const [{ locale }, params] = await Promise.all([getSiteContext(), searchParams])
  return <ResetPasswordForm locale={locale} token={params.token || ''} accountType={params.type === 'company' ? 'company' : 'candidate'} />
}
