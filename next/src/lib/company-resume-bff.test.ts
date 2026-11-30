import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// These tests isolate transport/auth; bff-i18n.test.ts covers regional resolution.
vi.mock('./site-resolver.server', () => ({ resolveSiteFor: vi.fn(async () => ({ site: { locale: 'pt-BR', country_code: 'BR' } })) }))
import { authenticatedCompanyResumeProxy, resolveCompanyRoute } from './company-bff'
import { COMPANY_ROUTES } from './company-bff-routes'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
const request = (cookie = 'pej_company_access=access') => new NextRequest('http://localhost:3001/br/bff/company/candidates/12/resume-file', { headers: { cookie } })
const binary = (headers: HeadersInit = {}) => new Response('%PDF-1.4\nQA', { headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename=curriculo-12.pdf', ...headers } })

describe('company authenticated resume BFF', () => {
  it('proxies authenticated bytes without caching or unsafe headers', async () => {
    vi.stubEnv('NEXT_INTERNAL_API_ORIGIN', 'http://127.0.0.1:5197')
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => binary({ 'set-cookie': 'unsafe=1' }))
    vi.stubGlobal('fetch', fetcher)
    const response = await authenticatedCompanyResumeProxy(request(), '/candidates/12/resume-file')
    expect(response.status).toBe(200); expect(await response.text()).toBe('%PDF-1.4\nQA')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="curriculo-12.pdf"')
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:5197/api/candidates/12/resume-file')
    expect(fetcher.mock.calls[0][1]?.cache).toBe('no-store')
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer access')
  })
  it('sanitizes filename and executable content type', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => binary({ 'content-type': 'text/html', 'content-disposition': 'inline; filename="../../secret.html"' })))
    const response = await authenticatedCompanyResumeProxy(request(), '/candidates/12/resume-file')
    expect(response.headers.get('content-type')).toBe('application/octet-stream')
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="curriculo"')
  })
  it('keeps JSON permission denials and handles missing sessions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"Download não autorizado"}', { status: 403, headers: { 'content-type': 'application/json' } })))
    const denied = await authenticatedCompanyResumeProxy(request(), '/candidates/12/resume-file')
    expect(denied.status).toBe(403); expect((await denied.json()).error).toBe('Download não autorizado')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } })))
    const anonymous = await authenticatedCompanyResumeProxy(request(''), '/candidates/12/resume-file')
    expect(anonymous.status).toBe(401)
  })
  it('reuses existing refresh flow for an expired access token', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response('{"access_token":"renewed","refresh_token":"refresh"}', { headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(binary())
    vi.stubGlobal('fetch', fetcher)
    const response = await authenticatedCompanyResumeProxy(request('pej_company_access=old; pej_company_refresh=refresh'), '/candidates/12/resume-file')
    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie().join('\n')).toContain('pej_company_access=renewed')
  })
  it('allows only GET on the closed route without query or browser authority', async () => {
    expect(resolveCompanyRoute('candidates/12/resume-file', 'GET', new URLSearchParams(), COMPANY_ROUTES)).toEqual({ target: '/candidates/12/resume-file' })
    expect(resolveCompanyRoute('candidates/12/resume-file', 'POST', new URLSearchParams(), COMPANY_ROUTES)).toEqual({ error: 'method' })
    expect(resolveCompanyRoute('candidates/12/resume-file', 'GET', new URLSearchParams('company_id=1'), COMPANY_ROUTES)).toEqual({ error: 'query' })
    expect(resolveCompanyRoute('candidates/../resume-file', 'GET', new URLSearchParams(), COMPANY_ROUTES)).toEqual({ error: 'path' })
    vi.stubGlobal('fetch', vi.fn())
    expect((await authenticatedCompanyResumeProxy(request(), '/candidates/12/profile')).status).toBe(400)
    expect((await authenticatedCompanyResumeProxy(new NextRequest(request().url+'?url=evil'), '/candidates/12/resume-file')).status).toBe(400)
    expect((await authenticatedCompanyResumeProxy(new NextRequest(request().url, { method: 'POST' }), '/candidates/12/resume-file')).status).toBe(405)
    expect(fetch).not.toHaveBeenCalled()
  })
})
