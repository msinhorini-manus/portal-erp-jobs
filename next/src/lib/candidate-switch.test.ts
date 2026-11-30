import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// These tests isolate transport/auth; bff-i18n.test.ts covers regional resolution.
vi.mock('./site-resolver.server', () => ({ resolveSiteFor: vi.fn(async () => ({ site: { locale: 'pt-BR', country_code: 'BR' } })) }))
import { switchCandidateSite } from './candidate-bff'

const req = (cookies: string, csrf = 'tok') => new NextRequest('https://jobs.portalerp.com/br/bff/candidate-switch/mx', {
  method: 'POST', headers: { host: 'jobs.portalerp.com', cookie: cookies, 'x-csrf-token': csrf, 'content-type': 'application/json' }, body: '{}',
})
afterEach(() => vi.unstubAllGlobals())

describe('switchCandidateSite', () => {
  it('abre a sessão no país de destino sem tocar nos cookies de origem e sem expor tokens', async () => {
    const calls: { url: string; headers: Headers }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: new Headers(init.headers) })
      return new Response(JSON.stringify({ first_entry: true, consent_required: true, access_token: 'NEWACC', refresh_token: 'NEWREF', user: { site_code: 'MX' } }), { status: 200, headers: { 'content-type': 'application/json' } })
    }))
    const res = await switchCandidateSite(req('pej_access=OLD; pej_refresh=OLDR; pej_csrf=tok'), 'mx')
    expect(res.status).toBe(200)
    expect(calls[0].url).toContain('/api/auth/candidate/switch-site')
    expect(calls[0].headers.get('X-Regional-Prefix')).toBe('/mx')
    expect(calls[0].headers.get('Authorization')).toBe('Bearer OLD')
    const body = await res.json()
    expect(body.consent_required).toBe(true)
    expect(JSON.stringify(body)).not.toMatch(/NEWACC|NEWREF/)
    const cookies = res.headers.getSetCookie()
    expect(cookies.some(c => c.startsWith('pej_access=NEWACC') && c.includes('Path=/mx') && c.includes('HttpOnly'))).toBe(true)
    expect(cookies.some(c => c.startsWith('pej_refresh=NEWREF') && c.includes('Path=/mx'))).toBe(true)
    expect(cookies.every(c => !c.includes('Path=/br'))).toBe(true)
  })
  it('recusa sem CSRF, país inválido ou mesmo país', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f)
    expect((await switchCandidateSite(req('pej_access=A; pej_csrf=tok', 'outro'), 'mx')).status).toBe(403)
    expect((await switchCandidateSite(req('pej_access=A; pej_csrf=tok'), '../x')).status).toBe(404)
    expect((await switchCandidateSite(req('pej_access=A; pej_csrf=tok'), 'br')).status).toBe(400)
    expect(f).not.toHaveBeenCalled()
  })
  it('sem sessão válida limpa cookies e devolve 401', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } })))
    const res = await switchCandidateSite(req('pej_csrf=tok'), 'mx')
    expect(res.status).toBe(401)
  })
})
