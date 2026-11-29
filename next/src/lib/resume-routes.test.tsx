import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resumeSegment as spaSegment } from '../../../frontend/src/lib/resume-route.js'
import { decidePublicRoute, internalSegment, isTranslatablePublicPath, localizeInternalPath, localizedSegment, RESUME_SEGMENTS, resumePath, resumeSegment } from './route-i18n'
import { regionalHref } from './regional-routes'
import { messagesFor } from '../i18n'
import { countryOverrides } from '../i18n/messages/overrides'
import { es } from '../i18n/messages/es'
import { en } from '../i18n/messages/en'
import { I18nProvider } from '../i18n/client'
const current = vi.hoisted(() => ({ country: 'br' }))
vi.mock('next/navigation', () => ({ useParams: () => current }))
vi.mock('next/link', () => ({ default: (props: Record<string, unknown>) => createElement('a', { ...props, 'data-next-link': 'true' }) }))
import RegionalLink from '../components/RegionalLink'

const cases = [
  ['BR', 'pt-BR', 'curriculo'], ['PT', 'pt-PT', 'curriculo'],
  ['MX', 'es-MX', 'curriculum'], ['AR', 'es-AR', 'curriculum'],
  ['CO', 'es-CO', 'hoja-de-vida'], ['CL', 'es-CL', 'curriculum'],
  ['PE', 'es-PE', 'curriculum'], ['EC', 'es-EC', 'curriculum'], ['ES', 'es-ES', 'curriculum'],
  ['US', 'en-US', 'resume'], ['CA', 'en-CA', 'resume'], ['AU', 'en-AU', 'resume'],
] as const

describe('editor de currículo por país', () => {
  it.each(cases)('%s: fonte Next e SPA, href e decisão do proxy', (country, locale, segment) => {
    expect(resumeSegment(country)).toBe(segment)
    expect(resumeSegment(country.toLowerCase())).toBe(segment)
    expect(spaSegment(country)).toBe(segment)
    expect(resumePath(country)).toBe(`/candidato/${segment}`)
    expect(regionalHref({ locale, url_prefix: `/${country.toLowerCase()}` }, 'candidate.resume')).toBe(`/${country.toLowerCase()}/candidato/${segment}`)
    expect(localizeInternalPath('/candidato/curriculo?from=panel#editor', locale, country)).toBe(`/candidato/${segment}?from=panel#editor`)
    expect(localizeInternalPath('/candidato/curriculo/', locale, country)).toBe(`/candidato/${segment}/`)
    expect(decidePublicRoute('/candidato/curriculo', locale, country)).toEqual(segment === 'curriculo' ? null : { kind: 'redirect', publicPath: `/candidato/${segment}` })
    expect(decidePublicRoute(`/candidato/${segment}`, locale, country)).toEqual(segment === 'curriculo' ? null : { kind: 'rewrite', internalPath: '/candidato/curriculo' })
    expect(isTranslatablePublicPath('/candidato/curriculo')).toBe(false)
  })
  it('país prevalece sobre idioma e APIs de dois argumentos seguem compatíveis', () => {
    expect(Object.keys(RESUME_SEGMENTS)).toHaveLength(12)
    expect(localizedSegment('candidato/curriculo', 'es-MX', 'CO')).toBe('candidato/hoja-de-vida')
    expect(localizedSegment('candidato/curriculo', 'en-US', 'BR')).toBe('candidato/curriculo')
    expect(localizedSegment('candidato/curriculo', 'es-CO')).toBe('candidato/hoja-de-vida')
    expect(internalSegment('candidato/hoja-de-vida', 'es-MX', 'CO')).toBe('candidato/curriculo')
    expect(localizeInternalPath('/candidato/curriculo/detalhe', 'es-CO', 'CO')).toBe('/candidato/curriculo/detalhe')
    expect(decidePublicRoute('/candidato/hoja-de-vida/detalhe', 'es-CO', 'CO')).toBeNull()
  })
  it.each(cases)('%s: RegionalLink usa âncora dura sem next/link', (country, locale, segment) => {
    current.country = country.toLowerCase()
    const child = createElement(RegionalLink, { href: '/candidato/curriculo?from=panel', className: 'edit' }, 'Editar')
    const html = renderToStaticMarkup(createElement(I18nProvider, { country, locale, messages: messagesFor({ locale, country_code: country }), children: child }))
    expect(html).toBe(`<a href="/${country.toLowerCase()}/candidato/${segment}?from=panel" class="edit">Editar</a>`)
  })
  it('Brasil preserva todos os caminhos, inclusive query, hash e subcaminhos', () => {
    for (const path of ['/', '/vagas', '/vagas?x=1#y', '/termos', '/candidato/login', '/candidato/curriculo', '/candidato/curriculo/', '/candidato/curriculo/?from=panel#x', '/candidato/curriculo/detail']) {
      expect(localizeInternalPath(path, 'pt-BR', 'BR')).toBe(path)
    }
  })
})

describe('terminologia por país', () => {
  it('CO sobrescreve toda menção espanhola a currículum, com gênero correto e textos legais preservados', () => {
    const effective = messagesFor({ locale: 'es-CO', country_code: 'CO' })
    for (const [key, value] of Object.entries(es)) {
      if (/currículum/i.test(value)) expect(key in countryOverrides.CO).toBe(true)
    }
    for (const [key, value] of Object.entries(effective)) expect(value, key).not.toMatch(/currículum|\bCV\b/i)
    expect(effective['consent.body']).toContain('Su hoja de vida es privada: solo la ven')
    expect(effective['cand.privacy.private']).toBe('Hoja de vida privada')
    expect(effective['cand.resume.edit']).toBe('Editar hoja de vida completa')
    expect(effective['privacy.s1.body']).toContain('Responsable del Tratamiento') // legal policy is covered in legal-countries.test.ts
  })
  it('inglês usa resume, nunca CV; pt-BR não recebe override', () => {
    for (const [key, value] of Object.entries(en)) expect(value, key).not.toMatch(/\bCV\b/)
    expect(countryOverrides.BR).toBeUndefined()
    const json = JSON.parse(readFileSync(new URL('../../../frontend/src/locales/en-US.json', import.meta.url), 'utf8'))
    expect(json.nav.register_cv).toBe('Upload your resume free')
    expect(json.adminViewAs.resumeHelp).not.toMatch(/\bCV\b/)
  })
})
