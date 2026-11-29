import type { Messages } from './pt-BR'
// Ajustes finos por país sobre o idioma-base (espanhol neutro único para os 5 países latinos).
export const countryOverrides: Record<string, Partial<Messages>> = {
  MX: {}, AR: {}, CL: {}, CO: {}, ES: {}, PT: {}, US: {},
}
