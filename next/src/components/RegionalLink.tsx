'use client'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { countryPrefix, regionalizePath } from '@/lib/regional-routes'
import { localizeInternalPath, resumePath } from '@/lib/route-i18n'
import { useLocale } from '@/i18n/client'
import type { ComponentProps } from 'react'

export default function RegionalLink(props: ComponentProps<typeof Link>) {
  const params = useParams<{ country?: string }>()
  const prefix = countryPrefix(params.country || '')
  const locale = useLocale()
  // Só caminhos sem prefixo (páginas públicas) são traduzidos; os já regionalizados passam intactos.
  const localize = (path: string) => path.startsWith('/') && !path.startsWith('//') && !/^\/[a-z]{2}(?:\/|[?#]|$)/.test(path) ? localizeInternalPath(path, locale, params.country) : path
  const href = typeof props.href === 'string' ? regionalizePath(prefix, localize(props.href)) : {
    ...props.href,
    pathname: props.href.pathname ? regionalizePath(prefix, localize(props.href.pathname)) : props.href.pathname,
  }
  // This document belongs to the legacy SPA behind Nginx, not the Next router.
  // A plain anchor prevents RSC prefetch/soft navigation while preserving /br.
  if (typeof href === 'string' && href.split(/[?#]/)[0] === `${prefix}${resumePath(params.country)}`) {
    return <a {...props} href={href} />
  }
  return <Link {...props} href={href} />
}
