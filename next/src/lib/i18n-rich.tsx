import React from 'react'
/** Substitui {chave} por nós React (links, negrito) dentro de um texto traduzido. */
export function rich(text: string, nodes: Record<string, React.ReactNode>): React.ReactNode[] {
  return text.split(/(\{\w+\})/g).map((part, index) => {
    const m = /^\{(\w+)\}$/.exec(part)
    return m && m[1] in nodes ? <React.Fragment key={index}>{nodes[m[1]]}</React.Fragment> : part
  })
}
