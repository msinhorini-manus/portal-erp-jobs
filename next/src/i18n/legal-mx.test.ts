import { describe, expect, it } from 'vitest'
import { messagesFor } from './index'

const mx = messagesFor({ locale: 'es-MX', country_code: 'MX' })
const ar = messagesFor({ locale: 'es-AR', country_code: 'AR' })
const br = messagesFor({ locale: 'pt-BR', country_code: 'BR' })

describe('Aviso de Privacidad do México (LFPDPPP)', () => {
  it('usa o aviso mexicano só no MX', () => {
    expect(mx['privacy.title']).toBe('Aviso de Privacidad')
    expect(mx['privacy.eyebrow']).toContain('LFPDPPP')
    expect(ar['privacy.title']).toBe('Política de Privacidad')
    expect(ar['privacy.eyebrow']).toContain('Ley 25.326')
    expect(br['privacy.title']).toBe('Política de Privacidade')
  })
  it('cobre os elementos do art. 15: responsável, finalidades, ARCO, autoridade e prazos', () => {
    const all = Object.entries(mx).filter(([k]) => k.startsWith('privacy.')).map(([, v]) => v).join(' ')
    for (const t of ['Responsable', 'responsable', 'ARCO', 'Secretaría Anticorrupción y Buen Gobierno', '20 días hábiles', '15 días hábiles', 'revocar', 'limitar el uso']) expect(all).toContain(t)
    expect(all).not.toMatch(/LGPD|ANPD|INAI/)
    expect(mx['privacy.s1.body']).toContain('Av. Paseo de la Reforma 180, pisos 12 y 14, Ciudad de México, C.P. 06600')
  })
  it('preserva os marcadores usados pelas páginas', () => {
    expect(mx['privacy.s8.body']).toMatch(/\{email\}.*\{policy\}.*\{terms\}/)
    expect(mx['terms.s8.body']).toContain('{email}')
    expect(mx['privacy.intro']).toContain('{brand}')
  })
  it('não toca os termos de outros países', () => {
    expect(ar['terms.s8.body']).not.toContain('México')
    expect(mx['terms.s1.body']).toBe(ar['terms.s1.body'])
  })
})
