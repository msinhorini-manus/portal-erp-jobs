/** Identificador fiscal da empresa por país. Sempre OPCIONAL (inclusive no Brasil). */
export type TaxIdInfo = { name: string; placeholder: string }
const TABLE: Record<string, TaxIdInfo> = {
  BR: { name: 'CNPJ', placeholder: '00.000.000/0000-00' },
  AR: { name: 'CUIT', placeholder: '30-12345678-9' },
  CL: { name: 'RUT', placeholder: '76.123.456-7' },
  CO: { name: 'NIT', placeholder: '900.123.456-7' },
  MX: { name: 'RFC', placeholder: 'ABC010101AB1' },
  PT: { name: 'NIF', placeholder: '501234567' },
  ES: { name: 'NIF/CIF', placeholder: 'B12345678' },
  US: { name: 'EIN', placeholder: '12-3456789' },
}
export const TAX_ID_MAX_LENGTH = 18
export function taxIdInfo(countryCode: string | undefined): TaxIdInfo | null {
  return TABLE[String(countryCode || '').toUpperCase()] || null
}

import { getT, type Translate } from './index'
/** Rótulo do campo fiscal no país (sempre marcado como opcional). */
export function taxIdLabel(t: Translate, countryCode: string | undefined): string {
  const info = taxIdInfo(countryCode)
  return info ? t('taxId.label', { name: info.name }) : t('taxId.labelGeneric')
}
/** Props do campo fiscal para páginas de servidor (site vem de getSiteContext). */
export function taxIdProps(site: { locale?: string; country_code?: string }) {
  return { taxIdLabel: taxIdLabel(getT(site), site.country_code), taxIdPlaceholder: taxIdInfo(site.country_code)?.placeholder }
}
