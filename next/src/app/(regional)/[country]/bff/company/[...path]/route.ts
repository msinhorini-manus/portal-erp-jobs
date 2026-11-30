import { withRegionalRoute } from '@/lib/regional-bff'
import { NextRequest, NextResponse } from 'next/server'

import { authenticatedCompanyLogoProxy, authenticatedCompanyProxy, authenticatedCompanyResumeProxy, resolveCompanyRoute } from '@/lib/company-bff'
import { COMPANY_ROUTES } from '@/lib/company-bff-routes'

async function proxy(request: NextRequest, context: { params: Promise<{ country: string; path: string[] }> }) {
  const { path } = await context.params
  const joined = path.join('/')
  const resolved = resolveCompanyRoute(joined, request.method, request.nextUrl.searchParams, COMPANY_ROUTES)
  if ('error' in resolved) {
    const status = resolved.error === 'method' ? 405 : resolved.error === 'query' ? 400 : 404
    const error = resolved.error === 'method' ? 'Método não permitido.' : resolved.error === 'query' ? 'Parâmetro de consulta não permitido.' : 'Rota não permitida.'
    return NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })
  }
  if (joined === 'profile/logo') return authenticatedCompanyLogoProxy(request)
  if (/^candidates\/\d+\/resume-file$/.test(joined)) return authenticatedCompanyResumeProxy(request, resolved.target)
  let target = joined === 'jobs' && request.method === 'POST' ? '/jobs/' : resolved.target
  if (request.method === 'GET' && /^jobs\/\d+$/.test(joined)) {
    target = `/jobs/my-jobs/${joined.split('/')[1]}`
  }
  return authenticatedCompanyProxy(request, target, { requireCsrf: !['GET', 'HEAD'].includes(request.method) })
}

type Context = { params: Promise<{ country: string; path: string[] }> }
export const GET = withRegionalRoute((request: NextRequest, context: Context) => proxy(request, context))
export const POST = withRegionalRoute((request: NextRequest, context: Context) => proxy(request, context))
export const PUT = withRegionalRoute((request: NextRequest, context: Context) => proxy(request, context))
export const PATCH = withRegionalRoute((request: NextRequest, context: Context) => proxy(request, context))
export const DELETE = withRegionalRoute((request: NextRequest, context: Context) => proxy(request, context))
