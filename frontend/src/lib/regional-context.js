import { validatePrefix } from './regional-runtime.js'

function tokenSiteCode(storage) {
  if (storage?.getItem('userType') !== 'admin') return null
  try {
    const payload = storage.getItem('authToken')?.split('.')[1]
    if (!payload) return null
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    // Routing hint only; never used for authorization or sent as client site authority.
    return typeof claims.site_code === 'string' ? claims.site_code : null
  } catch { return null }
}

function sitePrefix(site, legacy) {
  if (!site?.is_active) throw new Error('Região inexistente ou inativa.')
  if (legacy) return '' // old domain keeps its direct /api contract until the edge cutover
  return validatePrefix(site.url_prefix)
}

export async function resolveRegionalContext({ location = globalThis.location, storage = globalThis.localStorage, fetch = globalThis.fetch, developmentMode = import.meta.env?.DEV === true } = {}) {
  const segment = location.pathname.split('/')[1]
  const explicit = /^[a-z]{2}$/.test(segment) ? `/${segment}` : ''
  const adminPath = explicit ? location.pathname.slice(explicit.length) : location.pathname
  const admin = /^\/admin(?:\/|$)/.test(adminPath)
  const adminLogin = adminPath === '/admin/login'
  const legacy = location.hostname === 'jobs.portalerp.com.br' && !explicit
  const development = developmentMode && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !explicit
  const bootstrap = explicit || (legacy || development ? '' : '/br')
  const read = async (prefix, endpoint, headers) => {
    const response = await fetch(`${prefix}/api/${endpoint}`, { credentials: 'same-origin', cache: 'no-store', ...(headers ? { headers } : {}) })
    if (!response.ok) throw new Error('Não foi possível validar a região. Atualize a página ou tente novamente mais tarde.')
    return response.json()
  }
  // Explicit Admin URLs must never follow a token to a different country.
  // A prepared (inactive) country may be resolved only by its authorized Admin API.
  const claimCode = admin && !adminLogin ? tokenSiteCode(storage) : null
  if (explicit && admin && claimCode !== null) {
    if (claimCode !== explicit.slice(1).toUpperCase()) {
      throw new Error('O país deste endereço não corresponde à sessão administrativa. Entre novamente pelo Admin e selecione o país correto.')
    }
    const context = await read(explicit, 'admin/site-context', { Authorization: `Bearer ${storage.getItem('authToken')}` })
    if (context.site?.code !== claimCode || validatePrefix(context.site.url_prefix) !== explicit) throw new Error('Contexto regional inconsistente.')
    return { prefix: explicit, basename: explicit, site: context.site, admin: true }
  }
  let context = await read(bootstrap, 'context')
  let prefix = sitePrefix(context.site, legacy || development)
  if (explicit && prefix !== explicit) throw new Error('Região inexistente ou inativa.')
  if (!legacy && !development && !prefix) throw new Error('Configuração regional indisponível.')

  if (claimCode !== null && claimCode !== context.site.code) {
    if (!/^[A-Z]{2}$/.test(claimCode)) throw new Error('A região da sessão administrativa não está disponível. Entre novamente com uma sessão autorizada.')
    if (legacy || development) throw new Error('A sessão não corresponde à região deste domínio. Entre novamente.')
    prefix = validatePrefix(`/${claimCode.toLowerCase()}`)
    // Token claim selects the endpoint only. Flask authorizes access, including pre-launch.
    context = await read(prefix, 'admin/site-context', { Authorization: `Bearer ${storage.getItem('authToken')}` })
    if (context.site?.code !== claimCode || validatePrefix(context.site.url_prefix) !== prefix) throw new Error('Contexto regional inconsistente.')
  }
  return { prefix, basename: explicit ? prefix : '', site: context.site, admin }
}
