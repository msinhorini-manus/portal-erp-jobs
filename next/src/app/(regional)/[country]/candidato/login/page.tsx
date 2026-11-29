import type { Metadata } from 'next'
import { getT } from '@/i18n'
import { CandidateLoginForm } from '@/components/candidate/CandidateLoginForm'
import { getSiteContext } from '@/lib/site-resolver.server'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.candidateLogin'), robots: { index: false, follow: false } }
}

export default async function CandidateLoginPage() {
  const { locale } = await getSiteContext()
  return <CandidateLoginForm locale={locale} />
}
