import { NextRequest, NextResponse } from 'next/server'
import { countryPrefix, defaultCountry } from './lib/regional-routes'
import { internalApiOrigin, normalizeRequestHost, trustedRegionalHeaders } from './lib/regional-transport'
import { decidePublicRoute, localizedSegment } from './lib/route-i18n'
import { canonicalJobProxy } from './lib/job-proxy'
import { canonicalCompanyProxy } from './lib/company-proxy'
import { internalReadFetch } from './lib/internal-read-fetch'
import { regionalDiagnostic, regionalObservationFor } from './lib/regional-diagnostic.server'

export async function proxy(request: NextRequest) {
  const h = new Headers(request.headers)
  for (const name of [...h.keys()]) {
    if (/^(?:x-regional-|x-next-regional-)/i.test(name)) h.delete(name)
  }
  // Country-less public listing path: permanent redirect to the default country (no inference).
  if (request.nextUrl.pathname === '/vagas' || request.nextUrl.pathname === '/vagas/') {
    const country = defaultCountry()
    const url = new URL(`${countryPrefix(country)}/${localizedSegment('vagas', undefined, country)}`, request.nextUrl.origin); url.search = request.nextUrl.search
    return NextResponse.redirect(url, 301)
  }
  const country = request.nextUrl.pathname.split('/')[1] || ''
  const globals = new Set(['', 'robots.txt', 'sitemap.xml', '_next', 'assets', 'uploads', 'brand', 'admin', 'icon.png', 'og-image.png', 'og-image.svg', 'favicon.ico'])
  if (!globals.has(country) && !/^[a-z]{2}$/.test(country)) return new NextResponse('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } })
  if (/^[a-z]{2}$/.test(country)) {
    const prefix = countryPrefix(country)
    let host: string
    try { host = normalizeRequestHost(h.get('host') || request.nextUrl.host) } catch {
      return new NextResponse('Not found', { status: 404 })
    }
    // Resolution is always live: inactive/unknown countries fail before pages,
    // APIs and BFFs. Backend validates the active mapping, not a BR allowlist.
    const observation = regionalObservationFor(request)
    let phase: 'fetch' | 'http' | 'json' | 'validation' | undefined = 'fetch'
    let contextStatus: number | undefined
    try {
      const response = await internalReadFetch(`${internalApiOrigin()}/api/context`, { headers: trustedRegionalHeaders(host, prefix), cache: 'no-store' }, observation)
      phase = 'http'
      contextStatus = response.status
      if ([400, 404].includes(contextStatus)) {
        // A plain upstream 404 is normal for the MX/CO inactive controls.
        if (contextStatus !== 404 || (country !== 'mx' && country !== 'co')) regionalDiagnostic(observation, 'regional-proxy', phase, 'failure', contextStatus)
        return new NextResponse('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } })
      }
      if (!response.ok) {
        regionalDiagnostic(observation, 'regional-proxy', phase, 'failure', contextStatus)
        return new NextResponse('Regional service unavailable', { status: 503 })
      }
      phase = 'json'
      const context = await response.json()
      phase = 'validation'
      if (!context?.site?.is_active || context.site.url_prefix !== prefix || context.site.country_code?.toLowerCase() !== country || context.locale !== context.site.locale) {
        regionalDiagnostic(observation, 'regional-proxy', phase, 'failure', contextStatus)
        return new NextResponse('Not found', { status: 404 })
      }
      phase = undefined // Downstream jobs/company failures are not context failures.
      const jobResponse = await canonicalJobProxy(request.nextUrl.pathname, request.nextUrl.search, request.method, host, context)
      if (jobResponse) return jobResponse
      const companyResponse = await canonicalCompanyProxy(request.nextUrl.pathname, request.method, host, context)
      if (companyResponse) return companyResponse
      // Rotas públicas traduzidas: /mx/terminos -> pasta interna /mx/termos; /mx/termos -> 301 /mx/terminos.
      const decision = decidePublicRoute(request.nextUrl.pathname.slice(prefix.length) || '/', context.site.locale, country)
      if (decision?.kind === 'redirect') {
        const url = new URL(`${prefix}${decision.publicPath}`, request.nextUrl.origin); url.search = request.nextUrl.search
        return NextResponse.redirect(url, 301)
      }
      if (decision?.kind === 'rewrite') {
        // Use relative beforeFiles rewrites; NextURL normalizes the HTTP listen
        // IP to localhost and an absolute rewrite can be mistaken for external.
        h.set('x-next-regional-rewrite', decision.internalPath.slice(1))
      }
      h.set('x-next-regional-country', country)
      h.set('x-next-regional-prefix', prefix)
      h.set('x-next-regional-path', request.nextUrl.pathname)
      // Next rewrite /:country/api -> stable private /api keeps these headers.
      if (request.nextUrl.pathname.startsWith(`${prefix}/api/`)) {
        h.set('X-Regional-Host', host)
        h.set('X-Regional-Prefix', prefix)
      }
    } catch (error) {
      if (phase) regionalDiagnostic(observation, 'regional-proxy', phase, 'failure', contextStatus, error)
      return new NextResponse('Regional service unavailable', { status: 503 })
    }
  }
  // Global entry never infers a country from cookies/headers/geolocation.
  if (request.nextUrl.pathname === '/') {
    const url = request.nextUrl.clone(); url.pathname = countryPrefix(defaultCountry())
    return NextResponse.redirect(url, 307)
  }
  return NextResponse.next({ request: { headers: h } })
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.png|og-image.png|brand/|assets/|uploads/).*)'] }
