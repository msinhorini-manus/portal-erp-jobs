import { bffMessage } from './bff-i18n.server'
import type { MessageKey } from '@/i18n'
import { internalApiOrigin, requestRegion, trustedRegionalHeaders } from './regional-transport'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { COMPANY_LOGO_MAX_BYTES, COMPANY_LOGO_TYPES, companyLogoFileError } from './company-logo'

export const COMPANY_ACCESS_COOKIE = 'pej_company_access'
export const COMPANY_REFRESH_COOKIE = 'pej_company_refresh'
export const COMPANY_CSRF_COOKIE = 'pej_company_csrf'

const ACCESS_MAX_AGE = 15 * 60
const REFRESH_MAX_AGE = 7 * 24 * 60 * 60
const refreshFlights = new Map<string, Promise<Tokens | null>>()

type Tokens = { access_token: string; refresh_token: string }
type Payload = Record<string, unknown>

function backendOrigin(_request: NextRequest) { return internalApiOrigin() }

function regionalHeaders(request: NextRequest, headers?: HeadersInit) {
  const { host, prefix } = requestRegion(request)
  return trustedRegionalHeaders(host, prefix, headers)
}

async function parseBody(response: Response, request: NextRequest): Promise<Payload> {
  if ((response.headers.get('content-type') || '').includes('application/json')) {
    return response.json().catch(() => ({}))
  }
  return { error: response.ok ? undefined : await bffMessage(request, 'bff.invalidServiceResponse') }
}

function jsonResponse(body: unknown, status: number) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function validateCompanyCsrf(request: NextRequest) {
  const cookie = request.cookies.get(COMPANY_CSRF_COOKIE)?.value || ''
  const header = request.headers.get('x-csrf-token') || ''
  return Boolean(cookie && header && safeEqual(cookie, header))
}

export function clearCompanySessionCookies(response: NextResponse, request: NextRequest) {
  for (const name of [COMPANY_ACCESS_COOKIE, COMPANY_REFRESH_COOKIE, COMPANY_CSRF_COOKIE]) {
    response.cookies.set(name, '', {
      httpOnly: name !== COMPANY_CSRF_COOKIE,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: requestRegion(request).prefix,
      maxAge: 0,
    })
  }
  return response
}

export function setCompanySessionCookies(response: NextResponse, tokens: { access_token: string; refresh_token?: string }, request: NextRequest) {
  const common = { secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const, path: requestRegion(request).prefix }
  response.cookies.set(COMPANY_ACCESS_COOKIE, tokens.access_token, { ...common, httpOnly: true, maxAge: ACCESS_MAX_AGE })
  if (tokens.refresh_token) {
    response.cookies.set(COMPANY_REFRESH_COOKIE, tokens.refresh_token, { ...common, httpOnly: true, maxAge: REFRESH_MAX_AGE })
  }
  if (!response.cookies.get(COMPANY_CSRF_COOKIE)?.value) {
    response.cookies.set(COMPANY_CSRF_COOKIE, randomBytes(32).toString('base64url'), { ...common, httpOnly: false, maxAge: REFRESH_MAX_AGE })
  }
  return response
}

export async function callCompanyBackend(request: NextRequest, path: string, init: RequestInit = {}, token?: string) {
  const headers = regionalHeaders(request, init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body instanceof FormData) headers.delete('Content-Type')
  else if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return fetch(`${backendOrigin(request)}/api${path}`, { ...init, headers, cache: 'no-store' })
}

const FORBIDDEN_AUTHORITY_KEYS = new Set(['company_id', 'companyId', 'site_id', 'siteId', 'site_code', 'siteCode'])

export function containsBrowserAuthority(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(containsBrowserAuthority)
  return Object.entries(value as Payload).some(([key, nested]) => FORBIDDEN_AUTHORITY_KEYS.has(key) || containsBrowserAuthority(nested))
}

export async function readSafeJson(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  if (containsBrowserAuthority(body)) return null
  return body
}

export async function publicCompanyAuthRequest(
  request: NextRequest,
  backendPath: string,
  body: unknown,
  options: { establishSession?: boolean; requireCompany?: boolean; clearOnSuccess?: boolean } = {},
) {
  if (containsBrowserAuthority(body)) return jsonResponse({ error: await bffMessage(request, 'bff.browserAuthority') }, 400)
  const backend = await callCompanyBackend(request, backendPath, { method: 'POST', body: JSON.stringify(body) })
  const payload = await parseBody(backend, request)
  const accessToken = typeof payload.access_token === 'string' ? payload.access_token : null
  const refreshToken = typeof payload.refresh_token === 'string' ? payload.refresh_token : null
  delete payload.access_token
  delete payload.refresh_token

  if (options.requireCompany && backend.ok && (payload.user as { user_type?: string } | undefined)?.user_type !== 'company') {
    return clearCompanySessionCookies(jsonResponse({ error: await bffMessage(request, 'bff.companyRequired') }, 403), request)
  }
  const response = jsonResponse(payload, backend.status)
  if (backend.ok && options.establishSession && accessToken && refreshToken) {
    setCompanySessionCookies(response, { access_token: accessToken, refresh_token: refreshToken }, request)
  }
  if (backend.ok && options.clearOnSuccess) clearCompanySessionCookies(response, request)
  return response
}

export async function publicCompanyRequest(request: NextRequest, backendPath: string) {
  const method = request.method.toUpperCase()
  let body: string | undefined
  if (!['GET', 'HEAD'].includes(method)) {
    const parsed = await readSafeJson(request)
    if (parsed === null) return jsonResponse({ error: await bffMessage(request, 'bff.browserAuthority') }, 400)
    body = JSON.stringify(parsed)
  }
  const backend = await callCompanyBackend(request, backendPath, { method, body })
  return jsonResponse(await parseBody(backend, request), backend.status)
}

async function executeRefresh(request: NextRequest, refreshToken: string) {
  const backend = await callCompanyBackend(request, '/auth/refresh', { method: 'POST' }, refreshToken)
  const payload = await parseBody(backend, request)
  if (!backend.ok || typeof payload.access_token !== 'string') return null
  return {
    access_token: payload.access_token,
    refresh_token: typeof payload.refresh_token === 'string' ? payload.refresh_token : refreshToken,
  }
}

async function refreshCompanySession(request: NextRequest) {
  const refreshToken = request.cookies.get(COMPANY_REFRESH_COOKIE)?.value
  if (!refreshToken) return null
  const key = createHash('sha256').update(`${requestRegion(request).host}:${requestRegion(request).prefix}:${refreshToken}`).digest('hex')
  const active = refreshFlights.get(key)
  if (active) return active
  const flight = executeRefresh(request, refreshToken).finally(() => refreshFlights.delete(key))
  refreshFlights.set(key, flight)
  return flight
}

// Multipart is isolated from the JSON proxy used by jobs, CVs, team and profile fields.
export const COMPANY_LOGO_BODY_MAX_BYTES = COMPANY_LOGO_MAX_BYTES + 64 * 1024

async function boundedCompanyLogoBody(request: NextRequest): Promise<ArrayBuffer | null> {
  const reader = request.body?.getReader()
  if (!reader) return new ArrayBuffer(0)
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > COMPANY_LOGO_BODY_MAX_BYTES) {
        void reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength }
  return body.buffer
}

function sameCompanyPublicOrigin(request: NextRequest, origin: string | null) {
  if (!origin) return true
  try {
    // Nginx overwrites Host and X-Forwarded-Proto; Next may see its HTTP listener.
    // Never use X-Forwarded-Host or browser-supplied regional authority.
    const protocol = request.headers.get('x-forwarded-proto') || request.nextUrl.protocol.slice(0, -1)
    if (!['http', 'https'].includes(protocol)) return false
    const expected = new URL(`${protocol}://${requestRegion(request).host}`).origin
    return origin === expected
  } catch { return false }
}

export async function authenticatedCompanyLogoProxy(request: NextRequest) {
  let rotated: Tokens | null = null
  const respond = (body: unknown, status: number, clear = false) => {
    const response = jsonResponse(body, status)
    if (rotated) setCompanySessionCookies(response, rotated, request)
    return clear ? clearCompanySessionCookies(response, request) : response
  }
  const method = request.method.toUpperCase()
  if (!['POST', 'DELETE'].includes(method)) return respond({ error: await bffMessage(request, 'bff.methodNotAllowed') }, 405)
  if (request.nextUrl.search) return respond({ error: await bffMessage(request, 'bff.queryNotAllowed') }, 400)
  const origin = request.headers.get('origin')
  const fetchSite = request.headers.get('sec-fetch-site')
  if (!sameCompanyPublicOrigin(request, origin) || (fetchSite && !['same-origin', 'none'].includes(fetchSite)) || !validateCompanyCsrf(request)) {
    return respond({ error: await bffMessage(request, 'bff.csrfRetry') }, 403)
  }
  let accessToken = request.cookies.get(COMPANY_ACCESS_COOKIE)?.value
  if (!accessToken && !request.cookies.get(COMPANY_REFRESH_COOKIE)?.value) {
    return respond({ error: await bffMessage(request, 'bff.sessionExpired') }, 401, true)
  }
  try {
    if (!accessToken) {
      rotated = await refreshCompanySession(request)
      if (!rotated) return respond({ error: await bffMessage(request, 'bff.sessionExpired') }, 401, true)
      accessToken = rotated.access_token
    }
    // Reject anonymous/non-company/read-only callers before parsing or uploading media.
    let identityResponse = await callCompanyBackend(request, '/auth/me', { method: 'GET' }, accessToken)
    if (identityResponse.status === 401 && !rotated) {
      rotated = await refreshCompanySession(request)
      if (!rotated) return respond({ error: await bffMessage(request, 'bff.sessionExpired') }, 401, true)
      accessToken = rotated.access_token
      identityResponse = await callCompanyBackend(request, '/auth/me', { method: 'GET' }, accessToken)
    }
    if (identityResponse.status === 401) return respond({ error: await bffMessage(request, 'bff.sessionExpired') }, 401, true)
    if (!identityResponse.ok) return respond({ error: await bffMessage(request, 'bff.logoUnauthorized') }, identityResponse.status === 403 ? 403 : 503)
    const identity = await parseBody(identityResponse, request)
    if (identity.user_type !== 'company') return respond({ error: await bffMessage(request, 'bff.companyRequired') }, 403, true)
    const permissions = identity.permissions as { manage_company?: boolean } | undefined
    if (!['owner', 'admin'].includes(String(identity.role)) || permissions?.manage_company !== true) {
      return respond({ error: await bffMessage(request, 'bff.logoRoleRequired') }, 403)
    }

    let body: FormData | undefined
    if (method === 'POST') {
      const contentType = request.headers.get('content-type') || ''
      if (!/^multipart\/form-data(?:\s*;|$)/i.test(contentType) || !/;\s*boundary=/i.test(contentType)) {
        return respond({ error: await bffMessage(request, 'bff.logoMultipartRequired') }, 415)
      }
      const declared = request.headers.get('content-length')
      if (declared && (!/^\d+$/.test(declared) || Number(declared) > COMPANY_LOGO_BODY_MAX_BYTES)) {
        return respond({ error: await bffMessage(request, 'bff.uploadTooLarge') }, /^\d+$/.test(declared) ? 413 : 400)
      }
      const bounded = await boundedCompanyLogoBody(request)
      if (!bounded) return respond({ error: await bffMessage(request, 'bff.uploadTooLarge') }, 413)
      let parsed: FormData
      try { parsed = await new Response(bounded, { headers: { 'Content-Type': contentType } }).formData() }
      catch { return respond({ error: await bffMessage(request, 'bff.multipartInvalid') }, 400) }
      const entries = [...parsed.entries()]
      const file = parsed.get('logo')
      if (entries.length !== 1 || entries[0][0] !== 'logo' || !file || typeof file === 'string') {
        return respond({ error: await bffMessage(request, 'bff.logoSingleFile') }, 400)
      }
      const validationError = companyLogoFileError(file)
      if (validationError) {
        const key: MessageKey = !COMPANY_LOGO_TYPES.some(type => type === file.type) ? 'bff.logoType'
          : !file.size ? 'bff.logoEmpty' : 'bff.logoTooLarge'
        return respond({ error: await bffMessage(request, key) }, file.size > COMPANY_LOGO_MAX_BYTES ? 413 : 400)
      }
      body = new FormData()
      const extension = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : 'png'
      body.append('logo', file, `logo.${extension}`)
    } else if (request.body || Number(request.headers.get('content-length') || 0)) {
      return respond({ error: await bffMessage(request, 'bff.logoDeleteBody') }, 400)
    }

    // No URL, query, Authorization, Host or multipart metadata from the browser is forwarded.
    const execute = () => callCompanyBackend(request, '/companies/logo', { method, body, redirect: 'error' }, accessToken)
    let backend = await execute()
    if (backend.status === 401 && !rotated) {
      rotated = await refreshCompanySession(request)
      if (!rotated) return respond({ error: await bffMessage(request, 'bff.sessionExpired') }, 401, true)
      accessToken = rotated.access_token
      backend = await execute()
    }
    if (!backend.ok) {
      const status = backend.status
      const error = status === 401 ? await bffMessage(request, 'bff.sessionExpired')
        : status === 403 ? await bffMessage(request, 'bff.logoUnauthorized')
        : status === 413 ? await bffMessage(request, 'bff.logoTooLarge')
        : status === 400 || status === 415 ? await bffMessage(request, 'bff.logoValidationFailed')
        : await bffMessage(request, 'bff.logoChangeFailed')
      return respond({ error }, status, status === 401)
    }
    const payload = await parseBody(backend, request)
    return respond({ logo_url: payload.logo_url ?? null, company: payload.company, message: method === 'POST' ? await bffMessage(request, 'bff.logoUpdated') : await bffMessage(request, 'bff.logoRemoved') }, backend.status)
  } catch { return respond({ error: await bffMessage(request, 'bff.serviceUnavailable') }, 503) }
}

export async function authenticatedCompanyProxy(
  request: NextRequest,
  backendPath: string,
  options: { requireCsrf?: boolean; requireCompanyResponse?: boolean; clearOnSuccess?: boolean; resumeFile?: boolean } = {},
) {
  if (options.requireCsrf && !validateCompanyCsrf(request)) {
    return jsonResponse({ error: await bffMessage(request, 'bff.csrfRetry') }, 403)
  }

  const method = request.method
  let body: string | undefined
  if (!['GET', 'HEAD'].includes(method)) {
    const raw = await request.text()
    if (raw) {
      let parsed: unknown
      try { parsed = JSON.parse(raw) } catch { return jsonResponse({ error: await bffMessage(request, 'bff.jsonInvalid') }, 400) }
      if (containsBrowserAuthority(parsed)) return jsonResponse({ error: await bffMessage(request, 'bff.browserAuthority') }, 400)
      body = JSON.stringify(parsed)
    }
  }

  let accessToken = request.cookies.get(COMPANY_ACCESS_COOKIE)?.value
  let rotated: Tokens | null = null
  const execute = (token?: string) => callCompanyBackend(request, backendPath, { method, body, ...(options.resumeFile ? { redirect: 'error' as const } : {}) }, token)
  let backend = await execute(accessToken)
  if (backend.status === 401) {
    rotated = await refreshCompanySession(request)
    if (!rotated) return clearCompanySessionCookies(jsonResponse({ error: await bffMessage(request, 'bff.sessionExpired') }, 401), request)
    accessToken = rotated.access_token
    backend = await execute(accessToken)
  }

  if (options.resumeFile && backend.ok) {
    // Only inert document attachments; never pass cookies, URLs or arbitrary headers.
    const types = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/octet-stream']
    const type = (backend.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    const disposition = backend.headers.get('content-disposition') || ''
    const filename = disposition.match(/^attachment;\s*filename="?(curriculo-\d+\.(?:pdf|docx?))"?$/i)?.[1] || 'curriculo'
    const response = new NextResponse(backend.body, { status: backend.status, headers: {
      'Content-Type': types.includes(type) ? type : 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    } })
    if (rotated) setCompanySessionCookies(response, rotated, request)
    return response
  }
  const payload = await parseBody(backend, request)
  if (options.requireCompanyResponse && backend.ok && payload.user_type !== 'company') {
    return clearCompanySessionCookies(jsonResponse({ error: await bffMessage(request, 'bff.companyRequired') }, 403), request)
  }
  const response = jsonResponse(payload, backend.status)
  if (rotated) setCompanySessionCookies(response, rotated, request)
  if (options.clearOnSuccess && backend.ok) clearCompanySessionCookies(response, request)
  if (backend.status === 401 || (backend.status === 403 && String(payload.error || '').toLowerCase().includes('sess'))) {
    clearCompanySessionCookies(response, request)
  }
  return response
}

export async function authenticatedCompanyResumeProxy(request: NextRequest, backendPath: string) {
  if (request.method !== 'GET') return jsonResponse({ error: await bffMessage(request, 'bff.methodNotAllowed') }, 405)
  if (request.nextUrl.search || !/^\/candidates\/\d+\/resume-file$/.test(backendPath)) {
    return jsonResponse({ error: await bffMessage(request, 'bff.resumeRouteNotAllowed') }, 400)
  }
  try { return await authenticatedCompanyProxy(request, backendPath, { resumeFile: true }) }
  catch { return jsonResponse({ error: await bffMessage(request, 'bff.serviceUnavailable') }, 503) }
}

export async function logoutCompanySession(request: NextRequest) {
  if (!validateCompanyCsrf(request)) return jsonResponse({ error: await bffMessage(request, 'bff.csrfInvalid') }, 403)
  const access = request.cookies.get(COMPANY_ACCESS_COOKIE)?.value
  const refresh = request.cookies.get(COMPANY_REFRESH_COOKIE)?.value
  let backend = access ? await callCompanyBackend(request, '/auth/logout', { method: 'POST' }, access) : null
  if ((!backend || !backend.ok) && refresh) backend = await callCompanyBackend(request, '/auth/logout', { method: 'POST' }, refresh)
  const payload = backend ? await parseBody(backend, request) : { message: await bffMessage(request, 'bff.sessionClosed') }
  return clearCompanySessionCookies(jsonResponse(payload, backend?.status || 200), request)
}

export type CompanyRoute = {
  pattern: RegExp
  target: (match: RegExpMatchArray, query: URLSearchParams) => string
  methods: string[]
  query?: readonly string[]
}

export function resolveCompanyRoute(path: string, method: string, query: URLSearchParams, routes: CompanyRoute[]) {
  for (const route of routes) {
    const match = path.match(route.pattern)
    if (!match) continue
    if (!route.methods.includes(method)) return { error: 'method' as const }
    const allowed = new Set(route.query || [])
    if ([...query.keys()].some(key => !allowed.has(key) || FORBIDDEN_AUTHORITY_KEYS.has(key))) return { error: 'query' as const }
    return { target: route.target(match, query) }
  }
  return { error: 'path' as const }
}

export function allowedQuery(query: URLSearchParams, keys: readonly string[]) {
  const clean = new URLSearchParams()
  for (const key of keys) {
    for (const value of query.getAll(key)) clean.append(key, value)
  }
  const suffix = clean.toString()
  return suffix ? `?${suffix}` : ''
}
