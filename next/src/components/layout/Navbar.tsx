'use client'

import Link from '@/components/RegionalLink'
import { useState } from 'react'
import { Building2, Menu, User, X } from 'lucide-react'

import type { RegionalSite } from '@/lib/site'
import { BrandLockup } from './BrandLockup'
import { EcosystemBar } from './EcosystemBar'
import { SiteSelector } from './SiteSelector'
import { useT, type MessageKey } from '@/i18n/client'

const navLinks: { href: string; key: MessageKey }[] = [
  { href: '/vagas', key: 'nav.jobs' },
  { href: '/empresas', key: 'nav.companies' },
  { href: '/areas', key: 'nav.areas' },
  { href: '/tecnologias', key: 'nav.technologies' },
  { href: '/salarios', key: 'nav.salaries' },
  { href: '/conteudo', key: 'nav.content' },
]

type NavbarProps = {
  currentSite: RegionalSite
  sites: RegionalSite[]
}

export function Navbar({ currentSite, sites }: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const t = useT()

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-portal-dark text-white shadow-[0_10px_30px_rgba(15,37,48,0.16)]">
      <EcosystemBar />
      <div className="container mx-auto px-4 sm:px-6">
        <div className="flex min-h-[76px] items-center justify-between gap-4">
          <Link href="/" aria-label={t('brand.home')} className="shrink-0">
            <BrandLockup onDark priority className="w-[176px] sm:w-[204px]" />
          </Link>

          <nav className="hidden items-center gap-5 xl:flex" aria-label={t('nav.main')}>
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-sm font-semibold text-white/78 transition-colors hover:text-portal-orange"
              >
                {t(link.key)}
              </Link>
            ))}
          </nav>

          <div className="hidden items-center gap-3 xl:flex">
            <SiteSelector currentSite={currentSite} sites={sites} />
            <Link
              href="/candidato/login"
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-white/80 transition hover:bg-white/10 hover:text-white"
            >
              <User className="h-4 w-4" />
              {t('nav.candidate')}
            </Link>
            <Link
              href="/empresa/login"
              className="flex items-center gap-1.5 rounded-xl bg-portal-orange px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-portal-orange-dark"
            >
              <Building2 className="h-4 w-4" />
              {t('nav.company')}
            </Link>
          </div>

          <button
            type="button"
            className="rounded-lg border border-white/15 p-2 text-white transition hover:bg-white/10 xl:hidden"
            onClick={() => setMobileMenuOpen(value => !value)}
            aria-label={mobileMenuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>

        <div className="pb-3 xl:hidden">
          <SiteSelector currentSite={currentSite} sites={sites} compact />
        </div>

        {mobileMenuOpen && (
          <nav className="border-t border-white/10 py-5 xl:hidden" aria-label={t('nav.mobile')}>
            <div className="grid gap-2 sm:grid-cols-2">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="rounded-lg px-3 py-2.5 text-sm font-semibold text-white/80 transition hover:bg-white/10 hover:text-white"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {t(link.key)}
                </Link>
              ))}
              <Link
                href="/candidato/login"
                className="mt-2 rounded-lg border border-white/20 px-4 py-3 text-center text-sm font-semibold text-white"
                onClick={() => setMobileMenuOpen(false)}
              >
                {t('nav.candidateArea')}
              </Link>
              <Link
                href="/empresa/login"
                className="mt-2 rounded-lg bg-portal-orange px-4 py-3 text-center text-sm font-bold text-white"
                onClick={() => setMobileMenuOpen(false)}
              >
                {t('nav.companyArea')}
              </Link>
            </div>
          </nav>
        )}
      </div>
    </header>
  )
}
