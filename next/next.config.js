/** @type {import('next').NextConfig} */
const internalOrigin = (process.env.NEXT_INTERNAL_API_ORIGIN || 'http://127.0.0.1:5000').replace(/\/$/, '')
const nextConfig = {
  // Native slash redirects execute before proxy. Recreate their default rule
  // outside public job/company detail/short paths, which must never emit Location.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [{ source: '/:path((?![a-zA-Z]{2}/(?:vagas|vacantes|jobs|empleos|ofertas-de-empleo|ofertas-de-emprego|[Ee][Mm][Pp][Rr][Ee][Ss][Aa][Ss]|[Cc][Oo][Mm][Pp][Aa][Nn][Ii][Ee][Ss])/[^/]+).+)/', destination: '/:path', permanent: true }]
  },
  async rewrites() {
    return {
      // The proxy sets this sanitized marker only after live regional validation.
      // Relative config destinations avoid NextURL's 127.0.0.1 -> localhost
      // origin mismatch and never proxy TLS back to Next's HTTP listen port.
      beforeFiles: ['vagas', 'empresas', 'areas', 'tecnologias', 'salarios', 'conteudo', 'sobre', 'contato', 'termos', 'privacidade', 'candidato/curriculo'].map(internalPath => ({
        source: '/:country([a-z]{2})/:path*',
        has: [{ type: 'header', key: 'x-next-regional-rewrite', value: internalPath }],
        destination: `/:country/${internalPath}`,
      })),
      // Preserve the original array rewrites' afterFiles phase and API transport.
      afterFiles: [
        { source: '/:country([a-z]{2})/api/:collection(jobs|companies|applications|candidates)', destination: `${internalOrigin}/api/:collection/` },
        { source: '/:country([a-z]{2})/api/:path*', destination: `${internalOrigin}/api/:path*` },
      ],
    }
  },
  images: { remotePatterns: [
    { protocol: 'https', hostname: 'jobs.portalerp.com.br' },
    { protocol: 'https', hostname: 'jobs.portalerp.com' },
  ] },
}
module.exports = nextConfig
