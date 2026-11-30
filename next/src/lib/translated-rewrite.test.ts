import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '../proxy'

const require = createRequire(import.meta.url)
const config = require('../../next.config.js')
const { getRelativeURL } = require('next/dist/shared/lib/router/utils/relativize-url')
const { pathToRegexp } = require('next/dist/compiled/path-to-regexp')
const host = 'jobs.portalerp.com'
const context = (country: string, locale: string, isActive = true) => ({
  site: { country_code: country.toUpperCase(), locale, url_prefix: `/${country}`, is_active: isActive }, locale,
})
function stub(country = 'mx', locale = 'es-MX', isActive = true) {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(context(country, locale, isActive))))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
const request = (path: string, protocol: string) => new NextRequest(`${protocol}://127.0.0.1:3001${path}`, {
  headers: { host, 'x-forwarded-proto': protocol, 'x-forwarded-host': 'untrusted.invalid', 'x-next-regional-rewrite': 'termos', 'x-next-regional-country': 'mx' },
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('translated internal rewrites behind nginx and next start -H 127.0.0.1', () => {
  it('uses supported relative config rewrites instead of the normalized listen-IP origin', async () => {
    expect(config.experimental?.trustHostHeader).toBeUndefined()
    expect(config.skipProxyUrlNormalize).toBeUndefined()
    expect(request('/mx/terminos', 'https').nextUrl.hostname).toBe('localhost')
    expect(getRelativeURL('https://localhost:3001/mx/termos', 'https://127.0.0.1:3001/mx/terminos')).toMatch(/^https:/)
    const rules = await config.rewrites()
    expect(rules.beforeFiles).toHaveLength(11)
    for (const rule of rules.beforeFiles) {
      expect(rule.destination).toMatch(/^\/:country\//)
      expect(rule.has).toHaveLength(1)
      expect(rule.has[0]).toMatchObject({ type: 'header', key: 'x-next-regional-rewrite' })
      expect(pathToRegexp(rule.source).test('/mx/terminos')).toBe(true)
      expect(rule.destination).toBe(`/:country/${rule.has[0].value}`)
    }
    expect(rules.afterFiles).toEqual([
      { source: '/:country([a-z]{2})/api/:collection(jobs|companies|applications|candidates)', destination: 'http://127.0.0.1:5000/api/:collection/' },
      { source: '/:country([a-z]{2})/api/:path*', destination: 'http://127.0.0.1:5000/api/:path*' },
    ])
  })
  it.each(['https', 'http'].flatMap(protocol => [
    ['/mx/vacantes', 'vagas'], ['/mx/terminos', 'termos'], ['/mx/privacidad', 'privacidade'],
    ['/mx/nosotros', 'sobre'], ['/mx/contacto', 'contato'], ['/mx/contenido', 'conteudo'],
    ['/mx/candidato/curriculum', 'candidato/curriculo'],
  ].map(([path, internalPath]) => ({ protocol, path, internalPath }))))('marks only the validated $protocol $path translation and retains regional headers', async ({ protocol, path, internalPath }) => {
    const fetcher = stub()
    const response = await proxy(request(`${path}?utm=qa&filter=a%2Fb`, protocol))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-rewrite')).toBeNull()
    expect(response.headers.get('x-middleware-next')).toBe('1')
    expect(response.headers.get('x-middleware-request-x-next-regional-rewrite')).toBe(internalPath)
    expect(response.headers.get('x-middleware-request-x-next-regional-country')).toBe('mx')
    expect(response.headers.get('x-middleware-request-x-next-regional-prefix')).toBe('/mx')
    expect(response.headers.get('x-middleware-request-x-next-regional-path')).toBe(path)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(new Headers(fetcher.mock.calls[0][1].headers).get('x-regional-host')).toBe(host)
    const rules = await config.rewrites()
    expect(rules.beforeFiles.filter((rule: { has: Array<{ value: string }> }) => rule.has[0].value === internalPath)).toHaveLength(1)
  })
  it.each(['https', 'http'])('preserves %s aliases/default redirect and removes forged rewrite markers on BR/global paths', async protocol => {
    for (const [path, target] of [['/mx/vagas', '/mx/vacantes'], ['/mx/termos', '/mx/terminos']]) {
      stub()
      const response = await proxy(request(path, protocol))
      expect(response.status).toBe(301)
      expect(new URL(response.headers.get('location')!).pathname).toBe(target)
      expect(response.headers.get('x-middleware-rewrite')).toBeNull()
    }
    const defaultRedirect = await proxy(request('/vagas', protocol))
    expect(defaultRedirect.status).toBe(301)
    expect(new URL(defaultRedirect.headers.get('location')!).pathname).toBe('/br/vagas')
    for (const path of ['/br', '/br/vagas', '/br/termos', '/br/empresas', '/robots.txt', '/sitemap.xml']) {
      stub('br', 'pt-BR')
      const response = await proxy(request(path, protocol))
      expect(response.status).toBe(200)
      expect(response.headers.get('location')).toBeNull()
      expect(response.headers.get('x-middleware-rewrite')).toBeNull()
      expect(response.headers.get('x-middleware-request-x-next-regional-rewrite')).toBeNull()
      expect(response.headers.get('x-middleware-next')).toBe('1')
    }
  })
  it('rejects inactive MX before constructing a rewrite marker', async () => {
    stub('mx', 'es-MX', false)
    const response = await proxy(request('/mx/terminos', 'https'))
    expect(response.status).toBe(404)
    expect(response.headers.get('x-middleware-request-x-next-regional-rewrite')).toBeNull()
  })
})
