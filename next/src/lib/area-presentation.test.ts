// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { areaName, areaPresentation } from './area-presentation'
import catalog from './__fixtures__/areas-catalog.json'

const ES_NAMES = [
  'Administración y Finanzas', 'Blockchain y Web3', 'Consultoría y ERP',
  'Datos y Analítica', 'Desarrollo', 'DevOps y Cloud', 'Gestión y Liderazgo',
  'Inteligencia Artificial', 'IoT y Automatización', 'Marketing Digital',
  'Desarrollo Móvil', 'Producto y Proyectos', 'QA y Pruebas',
  'RR. HH. y Reclutamiento TI', 'Seguridad', 'Soporte e Infraestructura',
  'Capacitación e Implementación', 'Diseño UX/UI', 'Ventas y Preventa',
]

describe('catálogo de áreas: tradução somente de apresentação', () => {
  catalog.forEach((area, index) => {
    it(`MX exibe ${ES_NAMES[index]}, preservando a origem ${area.name}`, () => {
      const input = Object.freeze({ ...area })
      const before = JSON.stringify(input)
      const display = areaPresentation(input, 'es-MX')
      expect(display.displayName).toBe(ES_NAMES[index])
      expect(display.displayDescription).toBeTruthy()
      expect(display.displayDescription).not.toMatch(/Licenças|Criptomoedas|Indústria|Testes|Consultoria|Conteúdo/)
      expect(JSON.stringify(input)).toBe(before)
    })
    it(`BR mantém literalmente nome e descrição: ${area.name}`, () => {
      expect(areaPresentation(area, 'pt-BR')).toEqual({ displayName: area.name, displayDescription: area.description })
    })
    it(`inglês tem apresentação e PT conserva o catálogo: ${area.name}`, () => {
      expect(areaName(area.name, 'en-US')).toBeTruthy()
      expect(areaPresentation(area, 'pt-PT')).toEqual({ displayName: area.name, displayDescription: area.description })
    })
  })
  it('traduz todos os textos marcados na captura', () => {
    expect(areaPresentation(catalog[0], 'es-MX').displayDescription).toBe('Contratos, licencias, finanzas, compras')
    expect(areaPresentation(catalog[1], 'es-MX').displayDescription).toBe('Criptomonedas, contratos inteligentes, DeFi')
    expect(areaPresentation(catalog[8], 'es-MX').displayDescription).toBe('Industrial, sistemas embebidos, Industria 4.0')
    expect(areaName('Desenvolvimento', 'en-US')).toBe('Development')
    expect(areaName('Inteligência Artificial', 'en-US')).toBe('Artificial Intelligence')
  })
  it('não descarta áreas ou descrições customizadas do CMS', () => {
    expect(areaPresentation({ name: 'Área Especial XYZ', description: 'Conteúdo editorial novo' }, 'es-MX')).toEqual({ displayName: 'Área Especial XYZ', displayDescription: 'Conteúdo editorial novo' })
    expect(areaPresentation({ name: 'Desenvolvimento', description: 'Descrição customizada' }, 'es-MX')).toEqual({ displayName: 'Desarrollo', displayDescription: 'Descrição customizada' })
    expect(areaPresentation({ name: 'Desenvolvimento', description: null }, 'es-MX').displayDescription).toBeNull()
    expect(areaPresentation({ name: 'Desenvolvimento' }, 'es-MX').displayDescription).toBeUndefined()
  })
  it('normaliza somente a consulta de apresentação; não altera o texto recebido', () => {
    expect(areaName('  INTELIGENCIA ARTIFICIAL  ', 'es-MX')).toBe('Inteligencia Artificial')
    expect(areaName('  INTELIGENCIA ARTIFICIAL  ', 'pt-BR')).toBe('  INTELIGENCIA ARTIFICIAL  ')
    expect(areaName('Desenvolvimento', undefined)).toBe('Desenvolvimento')
    expect(areaName(undefined, 'es-MX')).toBe('')
    expect(areaName('Desenvolvimento', 'fr-FR')).toBe('Desenvolvimento')
  })
  it('o idioma espanhol é compartilhado sem ativar regiões', () => {
    expect(areaName('Desenvolvimento', 'es-ES')).toBe('Desarrollo')
    expect(areaName('Desenvolvimento', 'es-AR')).toBe('Desarrollo')
  })
  it('contrato de código: href e valores de busca continuam canônicos', () => {
    const home = readFileSync(new URL('../app/(regional)/[country]/page.tsx', import.meta.url), 'utf8')
    const areas = readFileSync(new URL('../app/(regional)/[country]/areas/page.tsx', import.meta.url), 'utf8')
    const search = readFileSync(new URL('../components/JobSearchClient.tsx', import.meta.url), 'utf8')
    const form = readFileSync(new URL('../components/company/CompanyJobForm.tsx', import.meta.url), 'utf8')
    for (const page of [home, areas]) {
      expect(page).toContain('encodeURIComponent(area.name)')
      expect(page).toContain('{displayName}')
      expect(page).toContain('{displayDescription}')
    }
    expect(search).toContain('value={item.name}>{areaName(item.name, locale)}')
    expect(form).toContain('value={item.id}>{areaName(item.name, locale)}')
    expect(form).toContain("update('area', item?.name || '')")
  })
})
