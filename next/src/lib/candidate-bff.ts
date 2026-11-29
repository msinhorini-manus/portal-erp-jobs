import { bffMessage } from './bff-i18n.server'
import { internalApiOrigin, requestRegion, trustedRegionalHeaders } from './regional-transport'
import { NextRequest, NextResponse } from 'next/server'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const ACCESS_COOKIE = 'pej_access'
export const REFRESH_COOKIE = 'pej_refresh'
export const CSRF_COOKIE = 'pej_csrf'

const ACCESS_MAX_AGE = 15 * 60
const REFRESH_MAX_AGE = 7 * 24 * 60 * 60
const refreshFlights = new Map<string, Promise<{ access_token: string; refresh_token: string } | null>>()

function backendOrigin(_request: NextRequest) { return internalApiOrigin() }

function regionalHeaders(request: NextRequest, headers?: HeadersInit) {
  const { host, prefix } = requestRegion(request)
  return trustedRegionalHeaders(host, prefix, headers)
}

async function parseBody(response: Response, request: NextRequest) {
  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return response.json().catch(() => ({}))
  }
  return { error: response.ok ? undefined : await bffMessage(request, 'bff.invalidAuthResponse') }
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function validateCsrf(request: NextRequest) {
  const cookie = request.cookies.get(CSRF_COOKIE)?.value || ''
  const header = request.headers.get('x-csrf-token') || ''
  return Boolean(cookie && header && safeEqual(cookie, header))
}

export function clearSessionCookies(response: NextResponse, request: NextRequest) {
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE, CSRF_COOKIE]) {
    response.cookies.set(name, '', {
      httpOnly: name !== CSRF_COOKIE,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: requestRegion(request).prefix,
      maxAge: 0,
    })
  }
  return response
}

export function setSessionCookies(
  response: NextResponse,
  tokens: { access_token: string; refresh_token?: string },
  request: NextRequest,
  prefix: string = requestRegion(request).prefix,
) {
  const common = {
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: prefix,
  }
  response.cookies.set(ACCESS_COOKIE, tokens.access_token, {
    ...common,
    httpOnly: true,
    maxAge: ACCESS_MAX_AGE,
  })
  if (tokens.refresh_token) {
    response.cookies.set(REFRESH_COOKIE, tokens.refresh_token, {
      ...common,
      httpOnly: true,
      maxAge: REFRESH_MAX_AGE,
    })
  }
  if (!response.cookies.get(CSRF_COOKIE)?.value) {
    response.cookies.set(CSRF_COOKIE, randomBytes(32).toString('base64url'), {
      ...common,
      httpOnly: false,
      maxAge: REFRESH_MAX_AGE,
    })
  }
  return response
}

export async function callBackend(
  request: NextRequest,
  path: string,
  init: RequestInit = {},
  token?: string,
) {
  const headers = regionalHeaders(request, init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return fetch(`${backendOrigin(request)}/api${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  })
}

function jsonResponse(body: unknown, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

export async function publicAuthRequest(
  request: NextRequest,
  backendPath: string,
  body: unknown,
  options: { establishSession?: boolean } = {},
) {
  const backend = await callBackend(request, backendPath, {
    method: 'POST',
    body: JSON.stringify(body),
  })
  const payload = await parseBody(backend, request) as Record<string, unknown>
  const accessToken = typeof payload.access_token === 'string' ? payload.access_token : null
  const refreshToken = typeof payload.refresh_token === 'string' ? payload.refresh_token : null
  delete payload.access_token
  delete payload.refresh_token

  const response = jsonResponse(payload, backend.status)
  if (backend.ok && options.establishSession && accessToken && refreshToken) {
    setSessionCookies(response, { access_token: accessToken, refresh_token: refreshToken }, request)
  }
  return response
}

async function executeRefresh(request: NextRequest, refreshToken: string) {
  const backend = await callBackend(request, '/auth/refresh', { method: 'POST' }, refreshToken)
  const payload = await parseBody(backend, request) as Record<string, unknown>
  if (!backend.ok || typeof payload.access_token !== 'string') return null
  return {
    access_token: payload.access_token,
    refresh_token: typeof payload.refresh_token === 'string' ? payload.refresh_token : refreshToken,
  }
}

async function refreshSession(request: NextRequest) {
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value
  if (!refreshToken) return null
  const refreshKey = createHash('sha256').update(`${requestRegion(request).host}:${requestRegion(request).prefix}:${refreshToken}`).digest('hex')
  const active = refreshFlights.get(refreshKey)
  if (active) return active

  const flight = executeRefresh(request, refreshToken).finally(() => refreshFlights.delete(refreshKey))
  refreshFlights.set(refreshKey, flight)
  return flight
}

export async function authenticatedProxy(
  request: NextRequest,
  backendPath: string,
  options: { requireCsrf?: boolean } = {},
) {
  if (options.requireCsrf && !validateCsrf(request)) {
    return jsonResponse({ error: await bffMessage(request, 'bff.csrfRetry') }, 403)
  }

  const method = request.method
  const body = method === 'GET' || method === 'HEAD' ? undefined : await request.text()
  let accessToken = request.cookies.get(ACCESS_COOKIE)?.value
  let rotatedTokens: { access_token: string; refresh_token: string } | null = null

  const execute = (token?: string) => callBackend(request, backendPath, { method, body }, token)
  let backend = await execute(accessToken)

  if (backend.status === 401) {
    rotatedTokens = await refreshSession(request)
    if (!rotatedTokens) {
      return clearSessionCookies(jsonResponse({ error: await bffMessage(request, 'bff.sessionExpired') }, 401), request)
    }
    accessToken = rotatedTokens.access_token
    backend = await execute(accessToken)
  }

  const payload = await parseBody(backend, request)
  const response = jsonResponse(payload, backend.status)
  if (rotatedTokens) setSessionCookies(response, rotatedTokens, request)
  if (backend.status === 401 || backend.status === 403 && (payload as { error?: string }).error?.includes('Sessão')) {
    clearSessionCookies(response, request)
  }
  return response
}

export async function logoutSession(request: NextRequest) {
  if (!validateCsrf(request)) {
    return jsonResponse({ error: await bffMessage(request, 'bff.csrfInvalid') }, 403)
  }
  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value
  let backend = accessToken
    ? await callBackend(request, '/auth/logout', { method: 'POST' }, accessToken)
    : null
  if ((!backend || !backend.ok) && refreshToken) {
    backend = await callBackend(request, '/auth/logout', { method: 'POST' }, refreshToken)
  }
  const payload = backend ? await parseBody(backend, request) : { message: await bffMessage(request, 'bff.sessionClosed') }
  return clearSessionCookies(jsonResponse(payload, backend?.status || 200), request)
}

// NextResponse.cookies is keyed by name, so same-name cookies for the target
// prefix would overwrite the origin ones. Append raw Set-Cookie headers instead.
function appendTargetCookies(response: NextResponse, tokens: { access_token: string; refresh_token: string }, prefix: string) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  const base = `; Path=${prefix}; SameSite=Strict${secure}`
  response.headers.append('Set-Cookie', `${ACCESS_COOKIE}=${tokens.access_token}${base}; HttpOnly; Max-Age=${ACCESS_MAX_AGE}`)
  response.headers.append('Set-Cookie', `${REFRESH_COOKIE}=${tokens.refresh_token}${base}; HttpOnly; Max-Age=${REFRESH_MAX_AGE}`)
  response.headers.append('Set-Cookie', `${CSRF_COOKIE}=${randomBytes(32).toString('base64url')}${base}; Max-Age=${REFRESH_MAX_AGE}`)
}
/**
 * Open the candidate session of another country from the current one.
 * Cookies are scoped by country prefix, so the origin session is read here and
 * the new tokens are written under the target prefix. The target comes from the
 * URL segment and is validated by the backend (active site only).
 */
export async function switchCandidateSite(request: NextRequest, targetCountry: string) {
  if (!validateCsrf(request)) {
    return jsonResponse({ error: await bffMessage(request, 'bff.csrfRetry') }, 403)
  }
  if (!/^[a-z]{2}$/.test(targetCountry)) return jsonResponse({ error: await bffMessage(request, 'bff.countryInvalid') }, 404)
  const origin = requestRegion(request)
  const targetPrefix = `/${targetCountry}`
  if (targetPrefix === origin.prefix) return jsonResponse({ error: await bffMessage(request, 'bff.sameCountry') }, 400)
  let accessToken = request.cookies.get(ACCESS_COOKIE)?.value
  let rotated: { access_token: string; refresh_token: string } | null = null
  const call = (token?: string) => fetch(`${backendOrigin(request)}/api/auth/candidate/switch-site`, {
    method: 'POST',
    headers: trustedRegionalHeaders(origin.host, targetPrefix, { Authorization: `Bearer ${token || ''}`, 'Content-Type': 'application/json' }),
    body: '{}',
    cache: 'no-store',
  })
  let backend = accessToken ? await call(accessToken) : null
  if (!backend || backend.status === 401) {
    rotated = await refreshSession(request)
    if (!rotated) return clearSessionCookies(jsonResponse({ error: await bffMessage(request, 'bff.sessionExpired') }, 401), request)
    accessToken = rotated.access_token
    backend = await call(accessToken)
  }
  const payload = await parseBody(backend, request) as Record<string, unknown>
  const access = typeof payload.access_token === 'string' ? payload.access_token : null
  const refresh = typeof payload.refresh_token === 'string' ? payload.refresh_token : null
  delete payload.access_token
  delete payload.refresh_token
  const response = jsonResponse(payload, backend.status)
  if (rotated) setSessionCookies(response, rotated, request)
  if (backend.ok && access && refresh) appendTargetCookies(response, { access_token: access, refresh_token: refresh }, targetPrefix)
  return response
}
