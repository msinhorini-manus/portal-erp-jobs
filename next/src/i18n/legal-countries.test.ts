import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { messagesFor, type MessageKey, type Messages } from './index'
import { countryOverrides } from './messages/overrides'
import { ptBR } from './messages/pt-BR'

const countries = [
  { code: 'AR', locale: 'es-AR', references: ['Ley 25.326', 'Agencia de Acceso a la Información Pública', 'AAIP'] },
  { code: 'CL', locale: 'es-CL', references: ['Ley 19.628', 'Ley 21.719', 'Ley 21.855', 'Agencia de Protección de Datos Personales'] },
  { code: 'CO', locale: 'es-CO', references: ['Ley 1581 de 2012', 'Decreto 1377 de 2013', 'Decreto 1074 de 2015', 'Superintendencia de Industria y Comercio', 'SIC', 'Política de Tratamiento de la Información'] },
  { code: 'ES', locale: 'es-ES', references: ['RGPD', 'Reglamento (UE) 2016/679', 'Ley Orgánica 3/2018', 'LOPDGDD', 'Agencia Española de Protección de Datos', 'AEPD'] },
  { code: 'PT', locale: 'pt-PT', references: ['RGPD', 'Regulamento (UE) 2016/679', 'Lei n.º 58/2019', 'Comissão Nacional de Proteção de Dados', 'CNPD'] },
  { code: 'US', locale: 'en-US', references: ['California Consumer Privacy Act', 'CCPA', 'California Privacy Rights Act', 'CPRA', 'California Privacy Protection Agency', 'Federal Trade Commission', 'COPPA'] },
] as const

const privacyKeys: MessageKey[] = [
  'privacy.eyebrow', 'privacy.meta', 'privacy.title', 'privacy.intro',
  ...Array.from({ length: 8 }, (_, index) => [
    `privacy.s${index + 1}.title` as MessageKey,
    `privacy.s${index + 1}.body` as MessageKey,
  ]).flat(),
]
const placeholders = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort()
const legalEntries = (messages: Messages) => Object.entries(messages)
  .filter(([key]) => key.startsWith('privacy.') || key.startsWith('terms.'))

// Hash of every pre-existing MX override, captured before adding other countries.
const originalMxHash = 'f80fc822f2f8d898a023c41fd4f328b1f6145bea2be33803aaf2ee24755adbbd'

describe('Avisos legais nacionais sem referências brasileiras', () => {
  for (const country of countries) {
    describe(`${country.code} (${country.locale})`, () => {
      const messages = messagesFor({ locale: country.locale, country_code: country.code })
      const overrides = countryOverrides[country.code]

      it('sobrescreve as 8 seções e os 4 textos de abertura', () => {
        for (const key of privacyKeys) {
          expect(overrides, key).toHaveProperty(key)
          expect(overrides[key], key).toBeTruthy()
          expect(messages[key], key).toBe(overrides[key])
        }
      })

      it('não deixa LGPD, ANPD, INAI ou foro brasileiro nos textos efetivos', () => {
        for (const [key, value] of legalEntries(messages)) {
          expect(value, key).not.toMatch(/LGPD|ANPD|INAI|Brasil|Brazil|São Paulo|Sao Paulo/i)
        }
      })

      it('cita as leis e autoridades locais', () => {
        const text = legalEntries(messages).map(([, value]) => value).join(' ')
        for (const reference of country.references) expect(text).toContain(reference)
      })

      it('preserva todos os placeholders do idioma-base em cada override', () => {
        for (const [key, value] of Object.entries(overrides)) {
          expect(placeholders(value!), key).toEqual(placeholders(ptBR[key as MessageKey]))
        }
        expect(messages['privacy.intro']).toContain('{brand}')
        expect(messages['privacy.s8.body']).toMatch(/\{email\}.*\{policy\}.*\{terms\}/)
        expect(messages['terms.s8.body']).toContain('{email}')
      })
    })
  }

  it('mantém o Brasil integralmente igual à fonte de verdade nos textos legais', () => {
    const br = messagesFor({ locale: 'pt-BR', country_code: 'BR' })
    expect(br['privacy.title']).toBe('Política de Privacidade')
    expect(legalEntries(br)).toEqual(legalEntries(ptBR))
  })

  it('mantém todos os overrides mexicanos sem alteração', () => {
    const serialized = JSON.stringify(Object.entries(countryOverrides.MX).sort(([a], [b]) => a.localeCompare(b)))
    expect(createHash('sha256').update(serialized).digest('hex')).toBe(originalMxHash)
    const mx = messagesFor({ locale: 'es-MX', country_code: 'MX' })
    expect(mx['privacy.title']).toBe('Aviso de Privacidad')
    expect(mx['privacy.eyebrow']).toContain('LFPDPPP')
    for (const [key, value] of Object.entries(countryOverrides.MX)) expect(mx[key as MessageKey]).toBe(value)
  })

  it('não altera os fallbacks dos países inativos sem override', () => {
    for (const country of [
      { country_code: 'PE', locale: 'es-PE' },
      { country_code: 'EC', locale: 'es-EC' },
      { country_code: 'CA', locale: 'en-CA' },
      { country_code: 'AU', locale: 'en-AU' },
    ]) {
      expect(countryOverrides[country.country_code]).toBeUndefined()
      expect(messagesFor(country)).toEqual(messagesFor({ locale: country.locale }))
    }
  })

  it('usa os prazos argentinos e a exceção de acesso gratuito antecipado', () => {
    const ar = messagesFor({ locale: 'es-AR', country_code: 'AR' })
    for (const text of ['seis meses', 'interés legítimo', '10 días corridos', '5 días hábiles', 'rectificación', 'actualización', 'supresión']) {
      expect(ar['privacy.s7.body']).toContain(text)
    }
  })

  it('registra a prorrogação chilena sem apresentar os novos direitos como vigentes', () => {
    const cl = messagesFor({ locale: 'es-CL', country_code: 'CL' })
    expect(cl['privacy.intro']).toContain('13 de diciembre de 2024')
    expect(cl['privacy.intro']).toContain('23 de noviembre de 2026')
    expect(cl['privacy.intro']).toContain('inicialmente prevista para el 1 de diciembre de 2026')
    expect(cl['privacy.intro']).toContain('al 15 de octubre de 2027')
    expect(cl['privacy.s7.body']).toContain('Desde el 15 de octubre de 2027')
    expect(cl['privacy.s7.body']).toContain('reconocerá')
    expect(cl['privacy.s7.body']).toContain('(ARCO), además de portabilidad y bloqueo')
    expect(cl['privacy.s7.body']).toContain('funciones preparatorias')
  })

  it('usa os prazos colombianos e exige consulta ou reclamo antes da queixa à SIC', () => {
    const co = messagesFor({ locale: 'es-CO', country_code: 'CO' })
    for (const text of ['10 días hábiles', '5 días hábiles adicionales', '15 días hábiles', '8 días hábiles adicionales', 'Una vez agotado el trámite']) {
      expect(co['privacy.s7.body']).toContain(text)
    }
    expect(co['terms.privacyLink']).toBe(co['privacy.title'])
  })

  it('cobre bases jurídicas, direitos, prazo e transferências para Espanha e Portugal', () => {
    const es = messagesFor({ locale: 'es-ES', country_code: 'ES' })
    const pt = messagesFor({ locale: 'pt-PT', country_code: 'PT' })
    for (const text of ['6.1.a', '6.1.b', '6.1.c', '6.1.f']) expect(es['privacy.s2.body']).toContain(text)
    for (const text of ['acceso', 'rectificación', 'supresión', 'limitación', 'portabilidad', 'oposición', 'un mes', 'otros dos meses']) {
      expect(es['privacy.s7.body']).toContain(text)
    }
    for (const text of ['acesso', 'retificação', 'apagamento', 'limitação', 'portabilidade', 'oposição', 'um mês', 'mais dois meses']) {
      expect(pt['privacy.s7.body']).toContain(text)
    }
    expect(es['privacy.s4.body']).toContain('Espacio Económico Europeo')
    expect(es['privacy.s4.body']).toContain('cláusulas contractuales tipo')
    expect(pt['privacy.s4.body']).toContain('Espaço Económico Europeu')
    expect(pt['privacy.s4.body']).toContain('cláusulas contratuais-tipo')
    expect(es['privacy.intro']).not.toMatch(/vosotros|vuestra|vuestros/i)
  })

  it('cobre aviso dos EUA, GPC, menores e limites dos termos at-will', () => {
    const us = messagesFor({ locale: 'en-US', country_code: 'US' })
    expect(us['privacy.intro']).toContain('no single comprehensive federal privacy law')
    expect(us['privacy.s1.body']).toContain('Sources are')
    expect(us['privacy.s4.body']).toContain('We do not sell personal information')
    expect(us['privacy.s4.body']).toContain('we do not share personal information for cross-context behavioral advertising')
    expect(us['privacy.s5.body']).toContain('each category')
    expect(us['privacy.s6.body']).toContain('We honor Global Privacy Control (GPC)')
    expect(us['privacy.s6.body']).toContain('not directed to children under 16')
    expect(us['privacy.s6.body']).toContain('do not knowingly collect personal information from children under 13')
    for (const text of ['access or know', 'delete', 'correct', 'opt out', 'do not discriminate', 'appeal', '45 days']) {
      expect(us['privacy.s7.body']).toContain(text)
    }
    expect(us['terms.privacyLink']).toBe(us['privacy.title'])
    expect(us['terms.s4.body']).toContain('not the employer')
    expect(us['terms.s4.body']).toContain('at-will under applicable law')
    expect(us['terms.s7.body']).toContain('cannot lawfully be excluded')
    expect(us['terms.s8.body']).toContain('subject to applicable law')
    expect(us['terms.s8.body']).not.toMatch(/California|New York|Delaware|arbitration/i)
  })
})
