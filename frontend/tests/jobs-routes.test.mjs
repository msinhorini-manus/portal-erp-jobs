import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import React from 'react'
import { JOB_SEGMENTS, localizeJobPath } from '../src/lib/jobs-route.js'
import { getRegionalRuntime, regionalHref, setRegionalRuntime } from '../src/lib/regional-runtime.js'
import { publicJobLink } from '../src/lib/public-job-link.js'

const cases = {
  BR: ['pt-BR', 'vagas'], PT: ['pt-PT', 'ofertas-de-emprego'],
  MX: ['es-MX', 'vacantes'], CO: ['es-CO', 'vacantes'], PE: ['es-PE', 'vacantes'], EC: ['es-EC', 'vacantes'],
  AR: ['es-AR', 'empleos'], CL: ['es-CL', 'empleos'], ES: ['es-ES', 'ofertas-de-empleo'],
  US: ['en-US', 'jobs'], CA: ['en-CA', 'jobs'], AU: ['en-AU', 'jobs'],
}
const job = { id: 12, public_company_slug: 'acme', public_title_slug: 'dev' }
const require = createRequire(import.meta.url)
const viteRequire = createRequire(require.resolve('vite/package.json'))
const { transformSync } = viteRequire('esbuild')
const source = readFileSync(new URL('../src/components/BridgeLink.jsx', import.meta.url), 'utf8')
const compiled = transformSync(source, { loader: 'jsx', format: 'cjs', jsx: 'automatic' }).code
const RouterLink = () => null
const module = { exports: {} }
vm.runInNewContext(compiled, { exports: module.exports, module, require: name => {
  if (name === 'react-router-dom') return { Link: RouterLink }
  if (name === '@/lib/regional-runtime.js') return { getRegionalRuntime, regionalHref }
  return require(name)
} })
const BridgeLink = module.exports.default

test('one shared table supports all 12 countries, public listing/query/details and preserves private paths', () => {
  assert.equal(Object.keys(JOB_SEGMENTS).length, 12)
  for (const [code, [locale, segment]] of Object.entries(cases)) {
    const prefix = `/${code.toLowerCase()}`
    const context = { prefix, basename: prefix, site: { code, country_code: code, locale, is_active: true } }
    setRegionalRuntime(context)
    assert.equal(localizeJobPath('/vagas?q=erp#results', code, locale), `/${segment}?q=erp#results`)
    assert.equal(regionalHref('/vagas?q=erp#results'), `${prefix}/${segment}?q=erp#results`)
    assert.equal(publicJobLink(job), `/${segment}/acme/dev/12`)
    assert.equal(regionalHref(publicJobLink(job)), `${prefix}/${segment}/acme/dev/12`)
    assert.equal(regionalHref('/empresa/vagas'), `${prefix}/empresa/vagas`)
    assert.equal(regionalHref('/empresa/vagas/12/editar'), `${prefix}/empresa/vagas/12/editar`)
    assert.equal(regionalHref('/admin/vagas'), '/admin/vagas')
    assert.equal(regionalHref('/api/jobs'), '/api/jobs')
    assert.equal(regionalHref(`${prefix}/${segment}`), `${prefix}/${segment}`)
    for (const path of ['https://external.test/vagas', '//external.test/vagas', '#vagas']) assert.equal(regionalHref(path), path)
    const link = BridgeLink({ to: '/vagas?q=erp', children: 'Jobs' })
    assert.equal(link.type, 'a')
    assert.equal(link.props.href, `${prefix}/${segment}?q=erp`)
    setRegionalRuntime({ ...context, basename: '' })
    assert.equal(publicJobLink(job), `${prefix}/${segment}/acme/dev/12`)
    assert.equal(regionalHref(publicJobLink(job)), `${prefix}/${segment}/acme/dev/12`)
  }
})
test('BR and the unprefixed legacy SPA retain exact paths; country wins over locale', () => {
  setRegionalRuntime({ prefix: '', basename: '', site: { code: 'BR', locale: 'pt-BR', is_active: true } })
  assert.equal(regionalHref('/vagas?x=1#results'), '/vagas?x=1#results')
  assert.equal(publicJobLink(job), '/vagas/acme/dev/12')
  assert.equal(BridgeLink({ to: '/vagas', children: 'Vagas' }).type, RouterLink)
  assert.equal(localizeJobPath('/vagas', 'ES', 'es-MX'), '/ofertas-de-empleo')
  assert.equal(localizeJobPath('/vagas', 'BR', 'en-US'), '/vagas')
  assert.equal(localizeJobPath('/vagasonline', 'ES', 'es-ES'), '/vagasonline')
})
