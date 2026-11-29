import { appFetch, validatePrefix } from './regional-runtime.js'

export const ADMIN_LOGIN_COUNTRIES = [
  { code: 'BR', name: 'Brasil' },
  { code: 'MX', name: 'México' },
  { code: 'AR', name: 'Argentina' },
  { code: 'CL', name: 'Chile' },
  { code: 'CO', name: 'Colômbia' },
  { code: 'PT', name: 'Portugal' },
  { code: 'ES', name: 'Espanha' },
  { code: 'US', name: 'Estados Unidos' },
]

export function adminCountryPrefix(code) {
  if (typeof code !== 'string' || !/^[A-Z]{2}$/.test(code)) throw new Error('Código de país inválido.')
  return validatePrefix(`/${code.toLowerCase()}`)
}

export function adminCountryName(site) {
  return ADMIN_LOGIN_COUNTRIES.find(country => country.code === site?.code)?.name || site?.name || site?.code || 'País não informado'
}

export function adminCountryStatus(site) {
  if (site.is_active === true) return 'Ativo'
  return Array.isArray(site.domains) && site.domains.length > 0 ? 'Pré-lançamento' : 'Não preparado'
}

export function canActivateCountry(site, readiness) {
  return site.is_active !== true && readiness?.site?.code === site.code && readiness?.can_activate === true
}

export function canDeactivateCountry(site) {
  return site.code !== 'BR' && site.is_active === true
}

export function countryActivationMessage(site) {
  return `${adminCountryName(site)} (${site.code}): O país ficará visível ao público em https://jobs.portalerp.com${adminCountryPrefix(site.code)}, entrará no sitemap e no seletor de países.`
}

export function formatCountryActivationDate(value, timezone = 'America/Sao_Paulo') {
  if (!value) return 'Nunca ativado'
  // Existing Flask ISO timestamps without an offset are UTC, not browser-local time.
  const normalized = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? `${value}Z` : value
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return 'Data indisponível'
  try {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: timezone || 'America/Sao_Paulo' }).format(date)
  } catch { return 'Data indisponível' }
}

export function createAdminCountriesClient({ fetch = appFetch, storage = globalThis.localStorage } = {}) {
  async function request(path, options = {}) {
    const response = await fetch(`/api/admin/sites${path}`, {
      ...options,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${storage?.getItem('authToken')}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      const message = response.status === 403 ? 'Somente administradores da plataforma.' : (typeof data.error === 'string' ? data.error : data.error?.message) || data.message || 'Não foi possível concluir a operação.'
      throw Object.assign(new Error(message), { status: response.status })
    }
    return data
  }
  function path(code) { adminCountryPrefix(code); return `/${code}` }
  return {
    list: options => request('', options),
    readiness: (code, options) => request(`${path(code)}/readiness`, options),
    prepare: (code, options) => request(`${path(code)}/prepare`, { ...options, method: 'POST' }),
    setActive: (code, isActive, options) => {
      if (typeof isActive !== 'boolean') throw new Error('Status de país inválido.')
      if (code === 'BR' && !isActive) throw new Error('O Brasil não pode ser desativado por esta tela.')
      return request(path(code), { ...options, method: 'PATCH', body: JSON.stringify({ is_active: isActive }) })
    },
  }
}
