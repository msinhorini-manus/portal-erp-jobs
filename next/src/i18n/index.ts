import { ptBR, type MessageKey, type Messages } from './messages/pt-BR'
import { ptPT } from './messages/pt-PT'
import { es } from './messages/es'
import { en } from './messages/en'
import { countryOverrides } from './messages/overrides'
export type { MessageKey, Messages }
export type Dictionary = 'pt-BR' | 'pt-PT' | 'es' | 'en'
const BASE: Record<Dictionary, Partial<Messages>> = { 'pt-BR': ptBR, 'pt-PT': ptPT, es, en }
/** Idioma do dicionário a partir do locale do site (ex.: es-MX -> es, en-US -> en). */
export function dictionaryFor(locale: string | undefined): Dictionary {
  const l = String(locale || '').toLowerCase()
  if (l === 'pt-pt') return 'pt-PT'
  if (l.startsWith('pt')) return 'pt-BR'
  if (l.startsWith('es')) return 'es'
  if (l.startsWith('en')) return 'en'
  return 'pt-BR'
}
/** Mensagens efetivas: pt-BR (nunca mostra chave) < idioma < ajuste do país. */
export function messagesFor(site: { locale?: string; country_code?: string } | undefined): Messages {
  const dict = dictionaryFor(site?.locale)
  const cc = String(site?.country_code || '').toUpperCase()
  return { ...ptBR, ...BASE[dict], ...(countryOverrides[cc] || {}) } as Messages
}
export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string
export function createT(messages: Messages): Translate {
  return (key, vars) => {
    const text = messages[key] ?? ptBR[key] ?? String(key)
    return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : text
  }
}
export function getT(site: { locale?: string; country_code?: string } | undefined): Translate { return createT(messagesFor(site)) }
