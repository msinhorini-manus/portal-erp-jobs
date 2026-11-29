import { getRegionalRuntime } from './regional-runtime.js'
import { publicJobRelativePath } from './public-job-url.js'
export function publicJobLink(job) {
  const runtime = getRegionalRuntime()
  if (!runtime.site?.is_active) throw new Error('Public job context unavailable')
  const relative = publicJobRelativePath(job, runtime.site.locale, runtime.site.country_code || runtime.site.code || runtime.basename.slice(1) || runtime.prefix.slice(1))
  return `${runtime.basename ? '' : runtime.prefix}${relative}`
}
