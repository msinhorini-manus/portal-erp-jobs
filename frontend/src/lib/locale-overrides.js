/** Merge only country-specific keys; never mutate the base language dictionary. */
export function mergeLocale(base, overrides) {
  const result = { ...base }
  for (const [key, value] of Object.entries(overrides)) {
    result[key] = value && typeof value === 'object' && !Array.isArray(value)
      ? mergeLocale(base[key] || {}, value)
      : value
  }
  return result
}
