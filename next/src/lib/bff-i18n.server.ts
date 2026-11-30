import { getT, type MessageKey, type Translate } from '@/i18n'
import { requestRegion } from './regional-transport'
import { resolveSiteFor } from './site-resolver.server'

const translators = new WeakMap<object, Promise<Translate>>()
// Display-only fallback if /api/context itself is unavailable. Never used to
// authorize a site, select an upstream, forward headers or change cookie scope.
const FALLBACK_LOCALES: Record<string, string> = {
  br: 'pt-BR', pt: 'pt-PT', mx: 'es-MX', ar: 'es-AR', cl: 'es-CL',
  co: 'es-CO', es: 'es-ES', us: 'en-US', au: 'en-AU',
}
type RegionalRequest = Parameters<typeof requestRegion>[0]

export async function bffMessage(request: RegionalRequest, key: MessageKey): Promise<string> {
  let translator = translators.get(request)
  if (!translator) {
    const { host, prefix } = requestRegion(request)
    translator = resolveSiteFor(host, prefix)
      .then(({ site }) => getT(site))
      .catch(() => getT({ country_code: prefix.slice(1).toUpperCase(), locale: FALLBACK_LOCALES[prefix.slice(1)] }))
    translators.set(request, translator)
  }
  return (await translator)(key)
}
