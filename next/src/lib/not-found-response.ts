/** Branded HTML 404 for the public detail proxies. Static: it never echoes the
 * request, job or company data, never sets Location and stays noindex/no-store. */
import { localizedSegment } from './route-i18n'

const COPY: Record<string, { title: string; text: string; home: string; jobs: string; jobsPath: string }> = {
  pt: { title: 'Página não encontrada', text: 'Esta vaga ou página não está mais disponível ou nunca existiu.', home: 'Ir para o início', jobs: 'Ver vagas abertas', jobsPath: 'vagas' },
  'pt-PT': { title: 'Página não encontrada', text: 'Esta oferta ou página já não está disponível ou nunca existiu.', home: 'Ir para o início', jobs: 'Ver ofertas de emprego', jobsPath: 'vagas' },
  es: { title: 'Página no encontrada', text: 'Esta vacante o página ya no está disponible o nunca existió.', home: 'Ir al inicio', jobs: 'Ver vacantes abiertas', jobsPath: 'vacantes' },
  en: { title: 'Page not found', text: 'This job or page is no longer available or never existed.', home: 'Go to home', jobs: 'See open jobs', jobsPath: 'jobs' },
}
export function notFoundResponse(prefix?: string, locale?: string, method = 'GET'): Response {
  const safePrefix = /^\/[a-z]{2}$/.test(prefix || '') ? prefix! : ''
  const language = (locale || 'pt-BR').toLowerCase()
  const baseCopy = COPY[language === 'pt-pt' ? 'pt-PT' : language.slice(0, 2)] || COPY.pt
  const country = safePrefix.slice(1).toUpperCase()
  const jobs = country === 'ES' ? 'Ver ofertas de empleo' : ['AR', 'CL'].includes(country) ? 'Ver empleos disponibles' : baseCopy.jobs
  const text = country === 'ES' ? 'Esta oferta o página ya no está disponible o nunca existió.' : baseCopy.text
  const copy = { ...baseCopy, jobs, text, jobsPath: localizedSegment('vagas', locale, country) }
  const html = `<!doctype html><html lang="${/^[a-zA-Z-]{2,10}$/.test(locale || '') ? locale : 'pt-BR'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>404 - ${copy.title} | Jobs by Portal ERP</title><style>body{margin:0;font-family:Inter,system-ui,sans-serif;background:#f8fafc;color:#0f2233;min-height:100vh;display:flex;align-items:center;justify-content:center;text-align:center}main{padding:24px;max-width:520px}h1{font-size:64px;margin:0;color:#e8871e}h2{font-size:24px;margin:8px 0}p{color:#5b6b7a}a{display:inline-block;margin:8px;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600}a.p{background:#e8871e;color:#fff}a.s{border:1px solid #0f2233;color:#0f2233}</style></head><body><main><h1>404</h1><h2>${copy.title}</h2><p>${copy.text}</p><a class="p" href="${safePrefix || '/'}">${copy.home}</a><a class="s" href="${safePrefix}/${copy.jobsPath}">${copy.jobs}</a></main></body></html>`
  return new Response(method === 'HEAD' ? null : html, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
}
