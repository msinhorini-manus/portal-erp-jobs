import type { Metadata } from 'next'
import { getT } from '@/i18n'
import { CandidateRegisterForm } from '@/components/candidate/CandidateRegisterForm'
import { getSiteContext } from '@/lib/site-resolver.server'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { site } = await getSiteContext((await params).country)
  return { title: getT(site)('meta.candidateRegister'), robots: { index: false, follow: false } }
}

export default async function CandidateRegisterPage() {
  const { locale } = await getSiteContext()
  return <CandidateRegisterForm locale={locale} />
}
