import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import React from 'react'
import { RESUME_SEGMENTS, resumeSegment, resumePath, resumeCountry, legacyResumeRedirect, isResumeEditorPath } from '../src/lib/resume-route.js'
import { setRegionalRuntime } from '../src/lib/regional-runtime.js'

const countries = {
  BR: ['pt-BR', 'curriculo'], PT: ['pt-PT', 'curriculo'],
  MX: ['es-MX', 'curriculum'], AR: ['es-AR', 'curriculum'], CL: ['es-CL', 'curriculum'],
  PE: ['es-PE', 'curriculum'], EC: ['es-EC', 'curriculum'], ES: ['es-ES', 'curriculum'],
  CO: ['es-CO', 'hoja-de-vida'], US: ['en-US', 'resume'], CA: ['en-CA', 'resume'], AU: ['en-AU', 'resume'],
}
const context = (code, locale) => ({ basename: `/${code.toLowerCase()}`, prefix: `/${code.toLowerCase()}`, site: { code, country_code: code, locale } })
const require = createRequire(import.meta.url)
const viteRequire = createRequire(require.resolve('vite/package.json'))
const { transformSync } = viteRequire('esbuild')
const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
const compiled = transformSync(appSource, { loader: 'jsx', format: 'cjs', jsx: 'automatic' }).code
const Stub = () => null
const Navigate = () => null
const Route = () => null
const elements = node => !node ? [] : Array.isArray(node) ? node.flatMap(elements) : typeof node === 'object' && node.props ? [node, ...elements(node.props.children)] : []
function renderApp(regional) {
  let state = 0
  const mocks = {
    react: { ...React, useState: () => [state++ === 0 ? regional : '', () => {}], useEffect: () => {} },
    'react-router-dom': { BrowserRouter: Stub, Routes: Stub, Route, Navigate },
    './lib/resume-route.js': { resumePath, resumeCountry, legacyResumeRedirect },
  }
  const generic = new Proxy({ __esModule: true, default: Stub }, { get: (target, key) => target[key] || Stub })
  const module = { exports: {} }
  vm.runInNewContext(compiled, { exports: module.exports, module, require: name => mocks[name] || (name.startsWith('react/jsx') ? require(name) : generic) })
  return elements(module.exports.default())
}

test('12 countries have one country-defined resume route and scoped session/logout checks', () => {
  assert.equal(Object.keys(RESUME_SEGMENTS).length, 12)
  for (const [code, [locale, segment]] of Object.entries(countries)) {
    const regional = context(code, locale)
    setRegionalRuntime(regional)
    assert.equal(resumeSegment(code), segment)
    assert.equal(resumeSegment(code.toLowerCase()), segment)
    assert.equal(resumePath(), `/candidato/${segment}`)
    assert.equal(resumeCountry(regional), code)
    assert.equal(isResumeEditorPath(`${regional.prefix}/candidato/${segment}`, regional), true)
    assert.equal(isResumeEditorPath(`${regional.prefix}/candidato/curriculo`, regional), true)
    assert.equal(isResumeEditorPath('/zz/candidato/curriculo', regional), false)
    assert.equal(isResumeEditorPath(`${regional.prefix}/candidato/${segment}/detail`, regional), false)
  }
})

test('App accepts only the current segment and redirects the old path with Navigate replace outside BR/PT', () => {
  for (const [code, [locale, segment]] of Object.entries(countries)) {
    const nodes = renderApp(context(code, locale))
    const routes = nodes.filter(node => node.type === Route)
    const canonical = routes.find(node => node.props.path === `/candidato/${segment}`)
    assert.ok(canonical, code)
    if (code === 'BR' || code === 'PT') {
      assert.equal(legacyResumeRedirect(code), null)
      assert.notEqual(canonical.props.element.type, Navigate)
      assert.equal(routes.filter(node => node.props.path === '/candidato/curriculo').length, 1)
    } else {
      const old = routes.find(node => node.props.path === '/candidato/curriculo')
      assert.equal(old.props.element.type, Navigate)
      assert.equal(old.props.element.props.to, `/candidato/${segment}`)
      assert.equal(old.props.element.props.replace, true)
    }
  }
})
