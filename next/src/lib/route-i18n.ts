/**
 * Rotas regionais: país > idioma > caminho interno. Módulo puro, compartilhado pelo proxy,
 * regionalHref, RegionalLink, sitemap e hreflang. As pastas do app continuam em português.
 * O editor de currículo é privado e pertence ao SPA; não entra em sitemap nem hreflang.
 */
import { JOB_SEGMENTS } from './public-job-url-core.js'

export type RouteLang = 'pt' | 'es' | 'en'

export const RESUME_SEGMENTS: Readonly<Record<string, string>> = {
  BR: 'curriculo', PT: 'curriculo',
  MX: 'curriculum', AR: 'curriculum', CL: 'curriculum', PE: 'curriculum', EC: 'curriculum', ES: 'curriculum',
  CO: 'hoja-de-vida', US: 'resume', CA: 'resume', AU: 'resume',
}
export function resumeSegment(countryCode: string | undefined | null): string {
  return RESUME_SEGMENTS[String(countryCode || '').toUpperCase()] ?? 'curriculo'
}
export function resumePath(countryCode: string | undefined | null): string {
  return `/candidato/${resumeSegment(countryCode)}`
}

type RouteNames = { languages: Record<RouteLang, string>; countries?: Readonly<Record<string, string>> }
const PUBLIC: Record<string, RouteNames> = {
  vagas: { languages: { pt: 'vagas', es: 'vacantes', en: 'jobs' }, countries: JOB_SEGMENTS },
  empresas: { languages: { pt: 'empresas', es: 'empresas', en: 'companies' } },
  areas: { languages: { pt: 'areas', es: 'areas', en: 'areas' } },
  tecnologias: { languages: { pt: 'tecnologias', es: 'tecnologias', en: 'technologies' } },
  salarios: { languages: { pt: 'salarios', es: 'salarios', en: 'salaries' } },
  conteudo: { languages: { pt: 'conteudo', es: 'contenido', en: 'content' } },
  sobre: { languages: { pt: 'sobre', es: 'nosotros', en: 'about' } },
  contato: { languages: { pt: 'contato', es: 'contacto', en: 'contact' } },
  termos: { languages: { pt: 'termos', es: 'terminos', en: 'terms' } },
  privacidade: { languages: { pt: 'privacidade', es: 'privacidad', en: 'privacy' } },
  'candidato/curriculo': {
    languages: { pt: 'candidato/curriculo', es: 'candidato/curriculum', en: 'candidato/resume' },
    countries: Object.fromEntries(Object.entries(RESUME_SEGMENTS).map(([code, segment]) => [code, `candidato/${segment}`])),
  },
}

export function routeLang(locale: string | undefined | null): RouteLang {
  const language = String(locale || '').split('-')[0].toLowerCase()
  return language === 'es' ? 'es' : language === 'en' ? 'en' : 'pt'
}

/** Optional country preserves the existing API; locale region is a compatibility fallback. */
export function localizedSegment(internal: string, locale: string | undefined | null, countryCode?: string | null): string {
  const country = String(countryCode || String(locale || '').split('-')[1] || '').toUpperCase()
  return PUBLIC[internal]?.countries?.[country] ?? PUBLIC[internal]?.languages[routeLang(locale)] ?? internal
}

export function internalSegment(segment: string, locale: string | undefined | null, countryCode?: string | null): string | null {
  for (const internal of Object.keys(PUBLIC)) if (localizedSegment(internal, locale, countryCode) === segment) return internal
  return null
}

/** Internal path without country prefix. Query/hash and existing Portuguese bytes stay intact. */
export function localizeInternalPath(path: string, locale: string | undefined | null, countryCode?: string | null): string {
  const resume = path.match(/^\/candidato\/curriculo(\/?)([?#][\s\S]*)?$/)
  if (resume) {
    return `/${localizedSegment('candidato/curriculo', locale, countryCode)}${resume[1]}${resume[2] || ''}`
  }
  const match = path.match(/^\/([^/?#]+)([\s\S]*)$/)
  if (!match) return path
  return `/${localizedSegment(match[1], locale, countryCode)}${match[2]}`
}

export type PublicRouteDecision = { kind: 'rewrite'; internalPath: string } | { kind: 'redirect'; publicPath: string } | null

/** Exact registered URLs only; detail pages still use their own proxies. */
export function decidePublicRoute(pathWithoutPrefix: string, locale: string | undefined | null, countryCode?: string | null): PublicRouteDecision {
  if (!/^\/[^?#]+$/.test(pathWithoutPrefix)) return null
  const segment = pathWithoutPrefix.replace(/^\//, '').replace(/\/$/, '')
  // The former language-only listing remains a permanent alias, never a second index.
  const jobs = PUBLIC.vagas
  const jobsName = localizedSegment('vagas', locale, countryCode)
  if (segment === jobs.languages[routeLang(locale)] && segment !== jobsName) {
    return { kind: 'redirect', publicPath: `/${jobsName}` }
  }
  const internal = internalSegment(segment, locale, countryCode)
  if (internal && internal !== segment) return { kind: 'rewrite', internalPath: `/${internal}` }
  if (PUBLIC[segment]) {
    const publicName = localizedSegment(segment, locale, countryCode)
    if (publicName !== segment) return { kind: 'redirect', publicPath: `/${publicName}` }
  }
  return null
}

/** Only public one-segment index pages have translated sitemap/hreflang entries. */
export function isTranslatablePublicPath(path: string): boolean {
  const match = path.match(/^\/([^/?#]+)\/?$/)
  return path === '/' || Boolean(match && PUBLIC[match[1]])
}
