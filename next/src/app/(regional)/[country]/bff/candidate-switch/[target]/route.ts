import { withRegionalRoute } from '@/lib/regional-bff'
import { NextRequest } from 'next/server'
import { switchCandidateSite } from '@/lib/candidate-bff'
async function POSTHandler(request: NextRequest, context: { params: Promise<{ country: string; target: string }> }) {
  const { target } = await context.params
  return switchCandidateSite(request, String(target))
}
export const POST = withRegionalRoute(POSTHandler)
