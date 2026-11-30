import type { Metadata } from 'next'
import { getT } from '@/i18n'
import { ForgotPasswordForm } from '@/components/candidate/ForgotPasswordForm'
import { getSiteContext } from '@/lib/site-resolver.server'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.forgot'), robots: { index: false, follow: false } }
}

export default async function ForgotPasswordPage() {
  const { locale } = await getSiteContext()
  return <ForgotPasswordForm locale={locale} />
}
