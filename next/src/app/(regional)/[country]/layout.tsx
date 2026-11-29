import type { Metadata } from 'next'
import { Inter, Manrope } from 'next/font/google'

import '../../globals.css'
import { Footer } from '@/components/layout/Footer'
import { Navbar } from '@/components/layout/Navbar'
import { getActiveSites, getSiteContext } from '@/lib/site-resolver.server'
import { openGraphLocale, requireCanonicalOrigin } from '@/lib/site'
import { getT, messagesFor } from '@/i18n'
import { I18nProvider } from '@/i18n/client'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope' })

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }): Promise<Metadata> {
  const { country } = await params
  const { site } = await getSiteContext(country)
  const origin = requireCanonicalOrigin(site)
  const t = getT(site)
  const copy = { title: t('meta.title'), description: t('meta.description'), keywords: t('meta.keywords').split('|') }

  return {
    metadataBase: new URL(origin),
    title: {
      default: copy.title,
      template: '%s | Jobs by Portal ERP',
    },
    description: copy.description,
    keywords: copy.keywords,
    authors: [{ name: 'Portal ERP Group' }],
    creator: 'Portal ERP Group',
    openGraph: {
      type: 'website',
      locale: openGraphLocale(site),
      siteName: 'Jobs by Portal ERP',
      title: copy.title,
      description: copy.description,
      images: [
        {
          url: `${origin}/og-image.png`,
          width: 1200,
          height: 628,
          alt: 'Jobs by Portal ERP',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: copy.title,
      description: copy.description,
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
  }
}

export default async function RootLayout({ children, params }: { children: React.ReactNode; params: Promise<{ country: string }> }) {
  const { country } = await params
  const [{ site }, activeSites] = await Promise.all([getSiteContext(country), getActiveSites(country)])

  const messages = messagesFor(site)
  return (
    <html lang={site.locale}>
      <body className={`${inter.variable} ${manrope.variable}`}>
        <div className="min-h-screen flex flex-col">
          <I18nProvider messages={messages} country={site.country_code} locale={site.locale}>
            <Navbar currentSite={site} sites={activeSites} />
            <main className="flex-1">{children}</main>
            <Footer t={getT(site)} />
          </I18nProvider>
        </div>
      </body>
    </html>
  )
}
