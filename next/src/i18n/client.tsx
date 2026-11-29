'use client'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { createT, type MessageKey, type Messages, type Translate } from './index'
export type { MessageKey }
const Ctx = createContext<Messages | null>(null)
export function I18nProvider({ messages, children }: { messages: Messages; children: ReactNode }) {
  return <Ctx.Provider value={messages}>{children}</Ctx.Provider>
}
export function useT(): Translate {
  const messages = useContext(Ctx)
  return useMemo(() => {
    if (!messages) throw new Error('useT requires I18nProvider')
    return createT(messages)
  }, [messages])
}
