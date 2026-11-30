import { describe, expect, it } from 'vitest'
import { experienceDuration, languageProficiency, professionalUrl, profileDate, profilePeriod } from './company-candidate-profile'

describe('company candidate profile', () => {
  it('formats calendar dates in PT-BR without browser timezone shifts', () => {
    expect(profileDate('2026-11-25T00:30:00', 'day')).toBe('25/11/2026')
    expect(profileDate('2022-03-01')).toBe('mar/2022')
    expect(profileDate('2020-02-30')).toBe('Não informado')
    expect(profilePeriod('2022-03-01', null, true)).toBe('mar/2022 – atual')
  })
  it('calculates inclusive calendar months and current durations', () => {
    expect(experienceDuration('2019-01-01', '2022-02-28')).toBe('3 anos e 2 meses')
    expect(experienceDuration('2022-03-01', null, true, new Date('2026-11-27T00:00:00Z'))).toBe('4 anos e 9 meses')
    expect(experienceDuration('2022-01-01', '2022-01-31')).toBe('1 mês')
    expect(experienceDuration('2022-01-01', '2022-12-31')).toBe('1 ano')
    expect(experienceDuration('2023-01-01', '2022-12-31')).toBe('')
    expect(experienceDuration(undefined, null)).toBe('')
  })
  it('allows only absolute HTTP(S) professional links without credentials', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,qa', '//evil.invalid', '/relative', 'https://user:secret@example.invalid', 'bad']) expect(professionalUrl(url)).toBeNull()
    expect(professionalUrl('https://example.invalid/credential')).toBe('https://example.invalid/credential')
    expect(professionalUrl('http://example.invalid/cv')).toBe('http://example.invalid/cv')
    expect(languageProficiency('advanced')).toBe('Avançado')
  })
})
