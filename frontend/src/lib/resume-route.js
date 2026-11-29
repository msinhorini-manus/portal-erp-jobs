import { getRegionalRuntime } from './regional-runtime.js'

export const RESUME_SEGMENTS = Object.freeze({
  BR: 'curriculo', PT: 'curriculo',
  MX: 'curriculum', AR: 'curriculum', CL: 'curriculum', PE: 'curriculum', EC: 'curriculum', ES: 'curriculum',
  CO: 'hoja-de-vida', US: 'resume', CA: 'resume', AU: 'resume',
})
export function resumeSegment(countryCode) {
  return RESUME_SEGMENTS[String(countryCode || '').toUpperCase()] || 'curriculo'
}
export function resumeCountry(context = getRegionalRuntime()) {
  return context.site?.country_code || context.site?.code || context.basename?.slice(1) || 'BR'
}
/** Router-relative path: BrowserRouter owns the /<cc> basename. */
export function resumePath(countryCode = resumeCountry()) {
  return `/candidato/${resumeSegment(countryCode)}`
}
/** The legacy path remains accepted for session recovery until Navigate replaces it. */
export function isResumeEditorPath(pathname, context = getRegionalRuntime()) {
  const prefix = context.basename || ''
  return pathname === `${prefix}${resumePath(resumeCountry(context))}` || pathname === `${prefix}/candidato/curriculo`
}
export function legacyResumeRedirect(countryCode = resumeCountry()) {
  const path = resumePath(countryCode)
  return path === '/candidato/curriculo' ? null : path
}
