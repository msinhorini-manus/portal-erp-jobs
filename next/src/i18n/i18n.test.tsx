// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('next/navigation', () => ({ useParams: () => ({ country: 'br' }) }))
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement, type ReactNode } from 'react'
const wrap = (messages: ReturnType<typeof messagesFor>, ...children: ReactNode[]) => createElement(I18nProvider, { messages, children })
import { dictionaryFor, getT, messagesFor } from './index'
import { I18nProvider } from './client'
import { ptBR } from './messages/pt-BR'
import { ptPT } from './messages/pt-PT'
import { es } from './messages/es'
import { en } from './messages/en'
import { Footer } from '@/components/layout/Footer'
import { Navbar } from '@/components/layout/Navbar'

const br = { code: 'BR', name: 'Brasil', country_code: 'BR', locale: 'pt-BR', currency_code: 'BRL', timezone: 'America/Sao_Paulo', canonical_origin: 'https://jobs.portalerp.com', url_prefix: '/br', regional_base_url: 'https://jobs.portalerp.com/br', is_active: true }
const placeholders = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join(',')
describe('dicionários', () => {
  for (const [name, d] of [['pt-PT', ptPT], ['es', es], ['en', en]] as const) {
    it(`${name} cobre todas as chaves, sem vazios e com os mesmos {placeholders}`, () => {
      for (const k of Object.keys(ptBR) as (keyof typeof ptBR)[]) {
        const v = (d as Record<string, string>)[k]
        expect(v, `${name}:${k}`).toBeTruthy()
        expect(placeholders(v), `${name}:${k}`).toBe(placeholders(ptBR[k]))
      }
      expect(Object.keys(d).filter(k => !(k in ptBR))).toEqual([])
    })
  }
  it('escolhe o dicionário pelo locale do site', () => {
    expect(dictionaryFor('pt-BR')).toBe('pt-BR'); expect(dictionaryFor('pt-PT')).toBe('pt-PT')
    expect(dictionaryFor('es-MX')).toBe('es'); expect(dictionaryFor('es-ES')).toBe('es'); expect(dictionaryFor('en-US')).toBe('en')
    expect(dictionaryFor(undefined)).toBe('pt-BR'); expect(dictionaryFor('fr-FR')).toBe('pt-BR')
  })
  it('país sobrescreve o idioma; ausência cai em pt-BR, nunca mostra a chave', () => {
    expect(getT({ locale: 'es-MX', country_code: 'MX' })('nav.jobs')).toBe(es['nav.jobs'])
    expect(getT({ locale: 'xx', country_code: 'ZZ' })('nav.jobs')).toBe('Vagas')
  })
})
describe('Brasil idêntico', () => {
  it('shell em pt-BR usa exatamente os textos originais', () => {
    const t = getT(br)
    const html = renderToStaticMarkup(wrap(messagesFor(br), createElement(Navbar, { currentSite: br as never, sites: [br as never] }), createElement(Footer, { t })))
    for (const s of ['Vagas', 'Empresas', 'Áreas', 'Tecnologias', 'Salários', 'Conteúdo', 'Candidato', 'Navegação principal', 'Ecossistema Portal ERP', 'Programa de Membros', 'Buscar vagas', 'Cadastrar currículo', 'Áreas de atuação', 'Publicar vaga', 'Empresas cadastradas', 'Conteúdo de carreira', 'O mercado de tecnologia trabalha aqui.', 'Todos os direitos reservados.', 'Jobs by Portal ERP — início']) expect(html, s).toContain(s)
  })
  it('es-MX renderiza em espanhol', () => {
    const mx = { ...br, code: 'MX', country_code: 'MX', locale: 'es-MX', name: 'México' }
    const html = renderToStaticMarkup(wrap(messagesFor(mx), createElement(Footer, { t: getT(mx) })))
    expect(html).toContain(es['footer.searchJobs']); expect(html).not.toContain('Buscar vagas')
  })
})
