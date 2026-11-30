import { JOB_SEGMENTS, jobCollection } from '../../../next/src/lib/public-job-url-core.js'

export { JOB_SEGMENTS }
/** Only the public listing/detail collection changes; private /empresa/vagas is untouched. */
export function localizeJobPath(path, countryCode, locale = 'pt-BR') {
  if (typeof path !== 'string' || !/^\/vagas(?=\/|[?#]|$)/.test(path)) return path
  return path.replace(/^\/vagas/, `/${jobCollection(locale || 'pt-BR', countryCode)}`)
}
