/**
 * Rotas públicas traduzidas por idioma. Módulo puro (sem React nem servidor): usado pelo proxy,
 * pelo regionalHref, pelo RegionalLink, pelo sitemap e pelo hreflang.
 *
 * As pastas do app continuam em português (fonte única das páginas). A URL pública do idioma é
 * reescrita para a pasta interna pelo proxy. Só páginas públicas indexáveis são traduzidas;
 * painéis (empresa/candidato), login, cadastro, bff e api mantêm o caminho interno.
 */
export type RouteLang = 'pt' | 'es' | 'en'

const PUBLIC: Record<string, Record<RouteLang, string>> = {
  vagas: { pt: 'vagas', es: 'vacantes', en: 'jobs' },
  empresas: { pt: 'empresas', es: 'empresas', en: 'companies' },
  areas: { pt: 'areas', es: 'areas', en: 'areas' },
  tecnologias: { pt: 'tecnologias', es: 'tecnologias', en: 'technologies' },
  salarios: { pt: 'salarios', es: 'salarios', en: 'salaries' },
  conteudo: { pt: 'conteudo', es: 'contenido', en: 'content' },
  sobre: { pt: 'sobre', es: 'nosotros', en: 'about' },
  contato: { pt: 'contato', es: 'contacto', en: 'contact' },
  termos: { pt: 'termos', es: 'terminos', en: 'terms' },
  privacidade: { pt: 'privacidade', es: 'privacidad', en: 'privacy' },
}

export function routeLang(locale: string | undefined | null): RouteLang {
  const language = String(locale || '').split('-')[0].toLowerCase()
  return language === 'es' ? 'es' : language === 'en' ? 'en' : 'pt'
}

/** Segmento público do idioma para uma pasta interna (ex.: termos -> terms). Desconhecido: igual. */
export function localizedSegment(internal: string, locale: string | undefined | null): string {
  return PUBLIC[internal]?.[routeLang(locale)] ?? internal
}

/** Pasta interna para um segmento público do idioma (ex.: terms -> termos). Desconhecido: null. */
export function internalSegment(segment: string, locale: string | undefined | null): string | null {
  const lang = routeLang(locale)
  for (const [internal, names] of Object.entries(PUBLIC)) if (names[lang] === segment) return internal
  return null
}

/** Caminho interno (sem prefixo de país, ex.: /termos ou /vagas?page=2) para o caminho público do idioma. */
export function localizeInternalPath(path: string, locale: string | undefined | null): string {
  const match = path.match(/^\/([^/?#]+)([\s\S]*)$/)
  if (!match) return path
  return `/${localizedSegment(match[1], locale)}${match[2]}`
}

export type PublicRouteDecision = { kind: 'rewrite'; internalPath: string } | { kind: 'redirect'; publicPath: string } | null

/**
 * Decisão do proxy para um caminho SEM o prefixo do país (ex.: /terminos, /vagas).
 * Só páginas-índice (um segmento): detalhes de vaga/empresa seguem pelos seus próprios proxies.
 * - segmento do idioma diferente do interno: reescreve para a pasta interna;
 * - segmento interno em português num idioma que o traduz: redireciona 301 para o público.
 */
export function decidePublicRoute(pathWithoutPrefix: string, locale: string | undefined | null): PublicRouteDecision {
  const match = pathWithoutPrefix.match(/^\/([^/]+)\/?$/)
  if (!match) return null
  const segment = match[1]
  const internal = internalSegment(segment, locale)
  if (internal && internal !== segment) return { kind: 'rewrite', internalPath: `/${internal}` }
  if (PUBLIC[segment]) {
    const publicName = localizedSegment(segment, locale)
    if (publicName !== segment) return { kind: 'redirect', publicPath: `/${publicName}` }
  }
  return null
}

/** Caminho interno (sem prefixo) de página-índice pública, sem subcaminhos: só estas têm rota traduzida e hreflang. */
export function isTranslatablePublicPath(path: string): boolean {
  const match = path.match(/^\/([^/?#]+)\/?$/)
  return path === '/' || Boolean(match && PUBLIC[match[1]])
}
