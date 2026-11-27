const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function calendar(value?: string | null) {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/)
  if (!match) return null
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null
  return { year, month, day }
}

export function profileDate(value?: string | null, style: 'month' | 'year' | 'day' = 'month') {
  const date = calendar(value)
  if (!date) return 'Não informado'
  if (style === 'year') return String(date.year)
  if (style === 'day') return `${String(date.day).padStart(2, '0')}/${String(date.month).padStart(2, '0')}/${date.year}`
  return `${MONTHS[date.month - 1]}/${date.year}`
}

export function profilePeriod(start?: string | null, end?: string | null, current = false, style: 'month' | 'year' = 'month') {
  return `${profileDate(start, style)} – ${current ? 'atual' : profileDate(end, style)}`
}

// Inclusive calendar months, matching curriculum periods (jan–fev = 2 months).
export function experienceDuration(start?: string | null, end?: string | null, current = false, now = new Date()) {
  const first = calendar(start)
  const last = current ? { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 } : calendar(end)
  if (!first || !last) return ''
  const months = (last.year - first.year) * 12 + last.month - first.month + 1
  if (months < 1) return ''
  const years = Math.floor(months / 12), remainder = months % 12
  return [years ? `${years} ${years === 1 ? 'ano' : 'anos'}` : '', remainder ? `${remainder} ${remainder === 1 ? 'mês' : 'meses'}` : ''].filter(Boolean).join(' e ')
}

export function professionalUrl(value?: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch { return null }
}

export function languageProficiency(value?: string) {
  const labels: Record<string, string> = { native: 'Nativo', fluent: 'Fluente', advanced: 'Avançado', intermediate: 'Intermediário', basic: 'Básico', beginner: 'Básico' }
  return value ? labels[value.toLowerCase()] || value : 'Não informado'
}
