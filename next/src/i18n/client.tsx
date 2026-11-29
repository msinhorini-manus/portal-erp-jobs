'use client'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { createT, messagesFor, type MessageKey, type Messages, type Translate } from './index'
export type { MessageKey }
type Value = { messages: Messages; country: string; locale: string }
// Sem provider (testes isolados, páginas fora do layout regional) o padrão é o Brasil: pt-BR, BR.
const FALLBACK: Value = { messages: messagesFor({ locale: 'pt-BR', country_code: 'BR' }), country: 'BR', locale: 'pt-BR' }
const Ctx = createContext<Value>(FALLBACK)
export function I18nProvider({ messages, country = '', locale = 'pt-BR', children }: { messages: Messages; country?: string; locale?: string; children: ReactNode }) {
  const value = useMemo(() => ({ messages, country, locale }), [messages, country, locale])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
/** Código ISO do país do site atual (ex.: BR, MX). */
export function useCountry(): string {
  return useContext(Ctx).country
}
/** Locale do site atual (ex.: pt-BR, es-MX). */
export function useLocale(): string {
  return useContext(Ctx).locale
}
export function useT(): Translate {
  const value = useContext(Ctx)
  return useMemo(() => createT(value.messages), [value])
}
