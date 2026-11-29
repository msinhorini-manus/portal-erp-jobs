/** Valor monetário. Brasil: idêntico ao formato anterior ("R$ 8.000"). Outros idiomas: moeda do anúncio/site, sem centavos. */
export function formatCurrencyPlain(value: number, locale: string, currency?: string): string {
  if (locale === 'pt-BR' && (!currency || currency === 'BRL')) return `R$ ${value.toLocaleString('pt-BR')}`
  if (currency) {
    try { return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value) } catch { /* moeda inválida: cai para número */ }
  }
  return value.toLocaleString(locale)
}
