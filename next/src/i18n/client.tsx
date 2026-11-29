'use client'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { createT, messagesFor, type MessageKey, type Messages, type Translate } from './index'
export type { MessageKey }
type Value = { messages: Messages; country: string }
// Sem provider (testes isolados, páginas fora do layout regional) o padrão é o Brasil: pt-BR, BR.
const FALLBACK: Value = { messages: messagesFor({ locale: 'pt-BR', country_code: 'BR' }), country: 'BR' }
const Ctx = createContext<Value>(FALLBACK)
export function I18nProvider({ messages, country = '', children }: { messages: Messages; country?: string; children: ReactNode }) {
  const value = useMemo(() => ({ messages, country }), [messages, country])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
/** Código ISO do país do site atual (ex.: BR, MX). */
export function useCountry(): string {
  return useContext(Ctx).country
}
export function useT(): Translate {
  const value = useContext(Ctx)
  return useMemo(() => createT(value.messages), [value])
}
