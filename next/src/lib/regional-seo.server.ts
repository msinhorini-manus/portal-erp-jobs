import type { Metadata } from 'next'
import type { RegionalSite } from './site'
import { openGraphLocale, requireCanonicalOrigin, requireRegionalBaseUrl } from './site'
import { regionalHref, regionalizePath, type RouteKey } from './regional-routes'
import { getSiteContext, getActiveSites } from './site-resolver.server'
import { isTranslatablePublicPath, localizeInternalPath } from './route-i18n'

export function regionalCanonical(site: RegionalSite, key: RouteKey, params: Record<string, string | number> = {}) {
  return `${requireCanonicalOrigin(site)}${regionalHref(site, key, params)}`
}
export type EquivalentPublication = { entityKey: string; site: RegionalSite; path: string; published: boolean; indexable: boolean }
export function getPublishedAlternates(entityKey: string, publications: EquivalentPublication[]) {
  const live = publications.filter(p => p.entityKey === entityKey && p.published && p.indexable && p.site.is_active)
  if (live.length < 2) return undefined
  const languages: Record<string, string> = {}
  for (const p of live) {
    requireRegionalBaseUrl(p.site)
    if (!/^[a-z]{2,3}-[A-Z]{2}$/.test(p.site.locale) || !p.path.startsWith(`${p.site.url_prefix}/`) && p.path !== p.site.url_prefix) throw new Error('Invalid publication alternate')
    if (languages[p.site.locale]) throw new Error('Ambiguous locale equivalent')
    languages[p.site.locale] = `${requireCanonicalOrigin(p.site)}${p.path}`
  }
  return languages
}
/** hreflang: só países ATIVOS, com a mesma página pública equivalente; precisa de 2+ versões e de locales distintos. */
export async function alternateLanguages(site: RegionalSite, path: string): Promise<Record<string, string> | undefined> {
  let sites: RegionalSite[] = []
  try { sites = typeof getActiveSites === 'function' ? await getActiveSites(site.country_code.toLowerCase()) : [] } catch { return undefined }
  const languages: Record<string, string> = {}
  for (const other of [site, ...sites.filter(s => s.code !== site.code)]) {
    if (!other.is_active) continue
    let url: string
    try { url = `${requireCanonicalOrigin(other)}${regionalizePath(other.url_prefix, localizeInternalPath(path, other.locale, other.country_code))}` } catch { continue }
    if (!/^[a-z]{2,3}-[A-Za-z]{2}$/.test(other.locale) || languages[other.locale]) return undefined
    languages[other.locale] = url
  }
  return Object.keys(languages).length >= 2 ? languages : undefined
}
export async function pageMetadata(metadata: Metadata, path: string, country: string, search?: Record<string, string | string[] | undefined>): Promise<Metadata> {
  const { site } = await getSiteContext(country)
  const translatable = isTranslatablePublicPath(path)
  let route = regionalizePath(site.url_prefix, translatable ? localizeInternalPath(path, site.locale, site.country_code) : path)
  // Search/filter permutations remain crawlable but aren't independently indexed.
  // Genuine pagination retains a self canonical and no campaign parameters.
  const page = Number(Array.isArray(search?.page) ? search?.page[0] : search?.page)
  if (Number.isInteger(page) && page > 1) route += `?page=${page}`
  const filtered = Object.keys(search || {}).some(key => !['page', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid'].includes(key) && Boolean(search?.[key]))
  const canonical = `${requireCanonicalOrigin(site)}${route}`
  const languages = translatable && !filtered ? await alternateLanguages(site, path) : undefined
  return {
    ...metadata,
    alternates: { canonical, ...(languages ? { languages } : {}) },
    openGraph: { type: 'website', ...(typeof metadata.title === 'string' ? { title: metadata.title } : {}), ...(metadata.description ? { description: metadata.description } : {}), ...metadata.openGraph, url: canonical, locale: openGraphLocale(site) },
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  }
}
