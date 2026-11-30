import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { getT, messagesFor } from '@/i18n'
import { es } from '@/i18n/messages/es'
import { en } from '@/i18n/messages/en'
import { ptPT } from '@/i18n/messages/pt-PT'
import { bffMessage } from './bff-i18n.server'
import { authenticatedProxy, logoutSession, publicAuthRequest, switchCandidateSite } from './candidate-bff'
import { authenticatedCompanyLogoProxy, authenticatedCompanyProxy, logoutCompanySession, publicCompanyAuthRequest, authenticatedCompanyResumeProxy } from './company-bff'
import { jobContractLabel, jobDate, jobDetailSalaryValue, jobEmployer, jobModalityLabel, jobSalaryRange, jobSalaryValue, jobSeniorityLabel, sanitizeJobCompany } from './job-presentation'
import { notFoundResponse } from './not-found-response'
import type { RegionalSite } from './site'

const mocks = vi.hoisted(() => ({ resolveSiteFor: vi.fn() }))
vi.mock('./site-resolver.server', () => ({ resolveSiteFor: mocks.resolveSiteFor }))
const mk = (country_code: string, locale: string, currency_code: string): RegionalSite => ({
  code: country_code, name: country_code, country_code, locale, currency_code, timezone: 'UTC',
  canonical_origin: 'https://jobs.portalerp.com', url_prefix: `/${country_code.toLowerCase()}`, is_active: true,
})
const sites = [mk('BR', 'pt-BR', 'BRL'), mk('MX', 'es-MX', 'MXN'), mk('US', 'en-US', 'USD'), mk('PT', 'pt-PT', 'EUR')]
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
function req(site: RegionalSite, method = 'POST', headers: Record<string, string> = {}, body?: BodyInit) {
  return new NextRequest(`https://jobs.portalerp.com${site.url_prefix}/bff/qa`, { method, headers, body })
}
const candidateCsrf = { cookie: 'pej_csrf=csrf', 'x-csrf-token': 'csrf' }
const companyCsrf = { cookie: 'pej_company_csrf=csrf', 'x-csrf-token': 'csrf' }
beforeEach(() => {
  mocks.resolveSiteFor.mockReset()
  mocks.resolveSiteFor.mockImplementation(async (_host: string, prefix: string) => {
    const site = sites.find(item => item.url_prefix === prefix)!
    return { site, locale: site.locale }
  })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe.each(sites)('BFF messages for $country_code ($locale)', site => {
  const t = getT(site)
  it('localizes CSRF errors in candidate and company BFF without changing status/shape', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher)
    for (const response of [
      await authenticatedProxy(req(site), '/candidates/me', { requireCsrf: true }),
      await authenticatedCompanyProxy(req(site), '/companies/', { requireCsrf: true }),
    ]) {
      expect(response.status).toBe(403)
      expect(await response.json()).toEqual({ error: t('bff.csrfRetry') })
      expect(response.headers.get('Cache-Control')).toBe('no-store')
    }
    expect(fetcher).not.toHaveBeenCalled()
    if (site.code === 'BR') expect(t('bff.csrfRetry')).toBe('Validação CSRF inválida. Atualize a página e tente novamente.')
    if (site.code === 'MX') expect(t('bff.csrfRetry')).toMatch(/validaci[oó]n|p[aá]gina|int[eé]nt/i)
    if (site.code === 'US') expect(t('bff.csrfRetry')).toMatch(/validation|refresh|page/i)
    if (site.code === 'PT') expect(t('bff.csrfRetry')).toMatch(/Validação CSRF inválida/)
  })
  it('localizes expired sessions and preserves cookie scope', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'backend-expired' }, 401)))
    for (const response of [await authenticatedProxy(req(site, 'GET'), '/auth/me'), await authenticatedCompanyProxy(req(site, 'GET'), '/auth/me')]) {
      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: t('bff.sessionExpired') })
      expect(response.headers.getSetCookie()).toHaveLength(3)
      for (const cookie of response.headers.getSetCookie()) expect(cookie).toContain(`Path=${site.url_prefix}`)
    }
    if (site.code === 'BR') expect(t('bff.sessionExpired')).toBe('Sessão expirada. Faça login novamente.')
    if (site.code === 'MX') expect(t('bff.sessionExpired')).toMatch(/sesi[oó]n/i)
    if (site.code === 'US') expect(t('bff.sessionExpired')).toMatch(/session.*expired/i)
    if (site.code === 'PT') expect(t('bff.sessionExpired')).not.toContain('Faça login')
  })
  it('localizes locally generated logout success and shorter CSRF errors', async () => {
    for (const response of [await logoutSession(req(site, 'POST', candidateCsrf)), await logoutCompanySession(req(site, 'POST', companyCsrf))]) {
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ message: t('bff.sessionClosed') })
    }
    expect(await (await logoutSession(req(site))).json()).toEqual({ error: t('bff.csrfInvalid') })
    if (site.code === 'BR') expect(t('bff.sessionClosed')).toBe('Sessão encerrada.')
    if (site.code === 'MX') expect(t('bff.sessionClosed')).toMatch(/sesi[oó]n/i)
    if (site.code === 'US') expect(t('bff.sessionClosed')).toMatch(/session/i)
  })
  it('localizes non-JSON fallback errors but never translates Flask payloads', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('upstream-html', { status: 502, headers: { 'content-type': 'text/html' } })))
    expect(await (await publicAuthRequest(req(site), '/auth/login/candidate', {})).json()).toEqual({ error: t('bff.invalidAuthResponse') })
    expect(await (await publicCompanyAuthRequest(req(site), '/auth/login/company', {})).json()).toEqual({ error: t('bff.invalidServiceResponse') })
    const payload = { error: 'Mensagem ORIGINAL do Flask', message: 'Sem tradução', code: 'VALIDATION', details: ['opaque'] }
    vi.stubGlobal('fetch', vi.fn(async () => json(payload, 422)))
    expect(await (await publicAuthRequest(req(site), '/auth/login/candidate', {})).json()).toEqual(payload)
    expect(await (await publicCompanyAuthRequest(req(site), '/auth/login/company', {})).json()).toEqual(payload)
  })
  it('localizes browser-authority, JSON, country and closed resume-route errors', async () => {
    expect(await (await publicCompanyAuthRequest(req(site), '/auth/login/company', { company_id: 1 })).json()).toEqual({ error: t('bff.browserAuthority') })
    expect(await (await authenticatedCompanyProxy(req(site, 'POST', {}, '{invalid'), '/companies/')).json()).toEqual({ error: t('bff.jsonInvalid') })
    expect(await (await switchCandidateSite(req(site, 'POST', candidateCsrf), '../x')).json()).toEqual({ error: t('bff.countryInvalid') })
    expect(await (await switchCandidateSite(req(site, 'POST', candidateCsrf), site.country_code.toLowerCase())).json()).toEqual({ error: t('bff.sameCountry') })
    expect(await (await authenticatedCompanyResumeProxy(req(site), '/candidates/1/resume-file')).json()).toEqual({ error: t('bff.methodNotAllowed') })
  })
  it('localizes logo successes and file validations without exposing backend messages', async () => {
    const make = (file?: File) => {
      const body = file ? new FormData() : undefined
      if (file) body!.append('logo', file)
      return req(site, file ? 'POST' : 'DELETE', { ...companyCsrf, cookie: companyCsrf.cookie + '; pej_company_access=access' }, body)
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/auth/me')
      ? json({ user_type: 'company', role: 'owner', permissions: { manage_company: true } })
      : json({ logo_url: null, company: { id: 1 }, message: 'backend-logo-success' })))
    const removed = await authenticatedCompanyLogoProxy(make())
    expect(await removed.json()).toEqual({ logo_url: null, company: { id: 1 }, message: t('bff.logoRemoved') })
    const updated = await authenticatedCompanyLogoProxy(make(new File(['png'], 'private.png', { type: 'image/png' })))
    expect((await updated.json()).message).toBe(t('bff.logoUpdated'))
    const invalid = await authenticatedCompanyLogoProxy(make(new File(['bad'], 'private.svg', { type: 'image/svg+xml' })))
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toEqual({ error: t('bff.logoType') })
  })
  it('passes translated labels, salary, currency and dates through optional presentation parameters', () => {
    const options = { t, locale: site.locale, currency: site.currency_code }
    expect(jobModalityLabel('hybrid', t)).toBe(t('jobpres.modality.hybrid'))
    expect(jobContractLabel('internship', t)).toBe(t('jobpres.contract.internship'))
    expect(jobSeniorityLabel('pleno', t)).toBe(t('jobpres.level.pleno'))
    expect(jobEmployer({ is_company_hidden: true }, t).name).toBe(t('jobpres.confidential'))
    expect(sanitizeJobCompany({ is_company_hidden: true, company_name: 'private' }, t).company_name).toBe(t('jobpres.confidential'))
    expect(jobSalaryRange(null, null, options)).toBe(t('jobpres.salaryNegotiable'))
    expect(jobDetailSalaryValue(8000, options)).toBe(new Intl.NumberFormat(site.locale, { style: 'currency', currency: site.currency_code, maximumFractionDigits: 0 }).format(8000))
    expect(jobDate('2026-11-29T12:00:00Z', site.locale)).toBe(new Date('2026-11-29T12:00:00Z').toLocaleDateString(site.locale))
    if (site.code === 'MX') expect(jobContractLabel('internship', t)).toMatch(/pasant[ií]a|pr[aá]cticas/i)
    if (site.code === 'US') { expect(jobModalityLabel('hybrid', t)).toBe('Hybrid'); expect(jobContractLabel('internship', t)).toBe('Internship') }
    if (site.code === 'PT') expect(jobSeniorityLabel('pleno', t)).toMatch(/interm[eé]dio/i)
  })
})

describe('BR backwards compatibility and trusted language resolution', () => {
  it('preserves all original labels and currency/date formats without optional arguments', () => {
    expect(jobModalityLabel('remote')).toBe('Remoto')
    expect(jobModalityLabel('hybrid')).toBe('Híbrido')
    expect(jobModalityLabel('onsite')).toBe('Presencial')
    expect(jobContractLabel('clt')).toBe('CLT')
    expect(jobContractLabel('pj')).toBe('PJ')
    expect(jobContractLabel('internship')).toBe('Estágio')
    expect(jobContractLabel('part_time')).toBe('Meio período')
    expect(jobSeniorityLabel('junior')).toBe('Júnior')
    expect(jobSeniorityLabel('pleno')).toBe('Pleno')
    expect(jobSeniorityLabel('senior')).toBe('Sênior')
    expect(jobEmployer({ is_company_hidden: true }).name).toBe('Empresa Confidencial')
    expect(jobSalaryRange()).toBe('Salário a combinar')
    expect(jobSalaryValue(8000)).toBe('R$ 8.000')
    expect(jobDetailSalaryValue(8000)).toBe(new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(8000))
    expect(jobDate('2026-11-29')).toBe(new Date('2026-11-29').toLocaleDateString('pt-BR'))
    expect(jobDate('invalid')).toBe('')
    expect(jobSalaryValue(0)).toBeNull()
    expect(jobDetailSalaryValue(NaN)).toBeNull()
    expect(jobContractLabel('custom-contract')).toBe('custom-contract')
    expect(jobModalityLabel('constructor')).toBe('constructor')
  })
  it('uses URL prefix/Host, ignores forged locale/country headers and resolves once per request', async () => {
    const request = req(sites[1], 'POST', { host: 'jobs.portalerp.com', 'x-regional-prefix': '/us', 'x-regional-host': 'attacker.invalid', 'x-next-regional-country': 'us', 'accept-language': 'en-US' })
    const first = await bffMessage(request, 'bff.sessionClosed')
    const second = await bffMessage(request, 'bff.csrfInvalid')
    expect(first).toBe(getT(sites[1])('bff.sessionClosed'))
    expect(second).toBe(getT(sites[1])('bff.csrfInvalid'))
    expect(mocks.resolveSiteFor).toHaveBeenCalledExactlyOnceWith('jobs.portalerp.com', '/mx')
  })
  it('follows actual backend site locale even for a synthetic country, not a country allowlist', async () => {
    mocks.resolveSiteFor.mockResolvedValue({ site: mk('ZZ', 'en-US', 'USD'), locale: 'en-US' })
    const result = await bffMessage(req(mk('ZZ', 'en-US', 'USD')), 'bff.sessionClosed')
    expect(result).toBe(getT({ locale: 'en-US', country_code: 'ZZ' })('bff.sessionClosed'))
  })
  it('keeps unavailable-context fallback display-only and does not throw sensitive errors', async () => {
    mocks.resolveSiteFor.mockRejectedValue(new Error('PRIVATE_ORIGIN TOKEN'))
    expect(await bffMessage(req(sites[3]), 'bff.serviceUnavailable')).toBe(getT(sites[3])('bff.serviceUnavailable'))
  })
  it('every new BFF/presentation key has a target-language entry rather than silently falling back to BR', () => {
    const keys = Object.keys(messagesFor(sites[0])).filter(key => key.startsWith('bff.') || key.startsWith('jobpres.'))
    expect(keys.length).toBeGreaterThanOrEqual(47)
    for (const dictionary of [es, en, ptPT]) {
      for (const key of keys) expect(Object.hasOwn(dictionary, key), `Missing target-language entry: ${key}`).toBe(true)
    }
    for (const site of sites.slice(1)) {
      const t = getT(site)
      for (const key of keys) expect(t(key as Parameters<typeof t>[0])).not.toBe(key)
    }
    expect(getT(sites[1])('bff.invalidAuthResponse')).not.toBe(getT(sites[0])('bff.invalidAuthResponse'))
    expect(getT(sites[2])('bff.invalidAuthResponse')).not.toBe(getT(sites[0])('bff.invalidAuthResponse'))
    expect(getT(sites[3])('jobpres.level.pleno')).not.toBe('Pleno')
  })
})

describe('static regional not-found response', () => {
  it('retains BR copy and links while using distinct pt-PT copy', async () => {
    const br = notFoundResponse('/br', 'pt-BR')
    expect(br.status).toBe(404)
    expect(await br.text()).toContain('Esta vaga ou página não está mais disponível ou nunca existiu.')
    const pt = notFoundResponse('/pt', 'pt-PT')
    const html = await pt.text()
    expect(html).toContain('Esta oferta ou página já não está disponível ou nunca existiu.')
    expect(html).toContain('Ver ofertas de emprego')
    expect(html).toContain('href="/pt/ofertas-de-emprego"')
    expect(html).toContain('lang="pt-PT"')
    expect(pt.headers.get('X-Robots-Tag')).toBe('noindex')
    expect(pt.headers.get('Cache-Control')).toBe('no-store')
  })
  it.each([['es-MX', '/mx', 'Ver vacantes abiertas', 'vacantes'], ['en-US', '/us', 'See open jobs', 'jobs']])('retains %s copy and language-specific links', async (locale, prefix, label, path) => {
    const html = await notFoundResponse(prefix, locale).text()
    expect(html).toContain(label)
    expect(html).toContain(`href="${prefix}/${path}"`)
  })
  it('HEAD stays bodyless and an unsafe prefix is never reflected', async () => {
    expect(await notFoundResponse('/pt', 'pt-PT', 'HEAD').text()).toBe('')
    expect(await notFoundResponse('//evil.invalid', 'pt-PT').text()).not.toContain('evil.invalid')
  })
})
