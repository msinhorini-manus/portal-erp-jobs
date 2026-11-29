'use client'
import Link from '@/components/RegionalLink'
import { useT, type MessageKey } from '@/i18n/client'

const ecosystemLinks: { href: string; key: MessageKey }[] = [
  { href: 'https://portalerp.com/br', key: 'eco.intelligence' },
  { href: 'https://membro.portalerp.com.br/', key: 'eco.members' },
  { href: 'https://portalerp.me/', key: 'eco.pro' },
]

export function EcosystemBar() {
  const t = useT()
  return (
    <div className="border-b border-slate-200 bg-[#f4f2ee] text-[#0F2530]">
      <div className="container mx-auto flex min-h-8 items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="https://portalerp.com/br"
          target="_blank"
          rel="noreferrer"
          className="text-[10px] font-extrabold uppercase tracking-[0.18em] transition-colors hover:text-portal-orange sm:text-[11px] sm:tracking-[0.22em]"
        >
          {t('eco.title')}
        </Link>

        <nav className="hidden items-center gap-4 text-[11px] font-semibold text-slate-600 md:flex" aria-label={t('eco.title')}>
          {ecosystemLinks.map(link => (
            <Link
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-portal-orange"
            >
              {t(link.key)}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  )
}
