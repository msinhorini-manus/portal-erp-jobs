/** Data de última atualização dos textos legais, formatada no idioma do site. */
export function legalDate(locale: string): string {
  return new Date(Date.UTC(2026, 8, 29)).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
