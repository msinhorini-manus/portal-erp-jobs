import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { File } from 'node:buffer'
import {
  canAdminExecute, canAdminPreview, createImportPreviewClient, getImportCountry, importRegionLabels,
  validateImportCapabilities, validateImportPlan, validateImportPreview,
} from '../src/lib/import-preview-client.js'
import { appFetch, setRegionalRuntime } from '../src/lib/regional-runtime.js'
import { capabilitiesFixture, previewFixture } from './import-preview.fixtures.mjs'

const region = country => setRegionalRuntime({ prefix: `/${country.toLowerCase()}`, basename: '', admin: true, site: { code: country, country_code: country } })
const caps = (country, execution = false) => ({ ...capabilitiesFixture, country_code: country, execution_enabled: execution })
const pid = `jipreview_${'c'.repeat(32)}`
const plan = country => ({ country_code: country, preview_id: pid, importable: 1, skipped: 4, max_jobs: 200, rows: [
  { line: 1, label: 'Vaga sintética', outcome: 'create', reason: 'ready' },
  ...['company_not_found', 'company_identity_conflict', 'company_not_approved', 'company_identity_missing'].map((reason, index) => ({ line: index + 2, label: 'Vaga sintética', outcome: 'skip', reason, message: 'NEVER SHOW SERVER TEXT' })),
] })
const batch = { batch_id: 8, preview_id: pid, status: 'applied', created: 1, skipped: 4, created_at: '2026-11-30T12:00:00Z', reverted_at: null }
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status })
const clientWith = fetcher => createImportPreviewClient({ fetcher, getAdminToken: () => 'synthetic-not-a-token' })
beforeEach(() => region('BR'))

for (const country of ['BR', 'MX']) {
  test(`${country}: strict validators accept only the expected runtime country and preserve it`, () => {
    region(country)
    assert.equal(getImportCountry(), country)
    assert.equal(validateImportCapabilities(caps(country)).country_code, country)
    assert.equal(canAdminPreview(caps(country)), true)
    assert.equal(canAdminExecute(caps(country)), false)
    assert.equal(canAdminExecute(caps(country, true)), true)
    assert.equal(validateImportPreview(previewFixture(5, country)).country_code, country)
    const result = validateImportPlan(plan(country))
    assert.equal(result.country_code, country)
    assert.match(result.rows[4].message, /opcional.*slug/)
    assert.match(result.rows[4].message, country === 'MX' ? /RFC.*México/ : /CNPJ.*Brasil/)
    assert.doesNotMatch(JSON.stringify(result), /NEVER SHOW SERVER TEXT/)
    const other = country === 'BR' ? 'MX' : 'BR'
    assert.equal(canAdminPreview(caps(other)), false)
    assert.equal(canAdminExecute(caps(other, true)), false)
    for (const bad of [other, null, undefined, country.toLowerCase(), '', 42]) {
      assert.throws(() => validateImportCapabilities({ ...caps(country), country_code: bad }), { code: 'invalid_response' })
      assert.throws(() => validateImportPreview({ ...previewFixture(0, country), country_code: bad }), { code: 'invalid_response' })
      assert.throws(() => validateImportPlan({ ...plan(country), country_code: bad }), { code: 'invalid_response' })
    }
  })

  test(`${country}: actual regional transport supports JSON/file preview, plan, confirm, history and revert`, async () => {
    region(country)
    const calls = []
    const transport = async (url, options) => {
      calls.push({ url, options })
      if (url.endsWith('/capabilities')) return reply(caps(country, true))
      if (url.endsWith('/preview')) return reply(previewFixture(5, country))
      if (url.endsWith('/plan')) return reply(plan(country))
      if (url.endsWith('/batches')) return reply({ batches: [batch] })
      if (url.endsWith('/revert')) return reply({ ...batch, status: 'reverted', reverted_at: '2026-11-30T12:01:00Z', archived: 1, kept_published: 0 })
      return reply({ ...batch, rows: plan(country).rows }) // No invented country_code in batch DTO.
    }
    const client = clientWith((input, options) => appFetch(input, options, { fetch: transport }))
    const capabilities = await client.capabilities()
    const file = new File(['{"empresas":[]}'], 'synthetic.json', { type: 'application/json' })
    assert.equal((await client.preview({ jsonText: '{"empresas":[]}', capabilities })).country_code, country)
    assert.equal((await client.preview({ file, capabilities })).country_code, country)
    assert.equal((await client.plan({ file, capabilities })).country_code, country)
    assert.equal((await client.confirm({ file, capabilities, previewId: pid })).batch_id, batch.batch_id)
    assert.equal((await client.batches({ capabilities }))[0].batch_id, batch.batch_id)
    assert.equal((await client.revert({ capabilities, batchId: batch.batch_id })).archived, 1)
    assert.ok(calls.every(call => call.url.startsWith(`/${country.toLowerCase()}/api/admin/importacoes/`)))
    assert.equal(calls[1].options.headers['Content-Type'], 'application/json')
    assert.equal(calls[2].options.headers['Content-Type'], undefined)
    assert.equal(calls[2].options.body.get('file').name, 'synthetic.json')
    assert.equal(calls[4].options.body.get('preview_id'), pid)
    assert.equal(calls.length, 7) // No automatic retry/double confirm.
  })

  test(`${country}: crossed capabilities, preview and plan responses fail closed`, async () => {
    region(country)
    const other = country === 'BR' ? 'MX' : 'BR'
    await assert.rejects(clientWith(async () => reply(caps(other))).capabilities(), { code: 'invalid_response' })
    await assert.rejects(clientWith(async () => reply(previewFixture(0, other))).preview({ jsonText: '{}', capabilities: caps(country) }), { code: 'invalid_response' })
    await assert.rejects(clientWith(async () => reply(plan(other))).plan({ jsonText: '{}', capabilities: caps(country, true) }), { code: 'invalid_response' })
    assert.equal(getImportCountry(), country)
  })

  test(`${country}: execution flag, actor, formats, size limits and expired/forbidden sessions stay enforced`, async () => {
    region(country)
    let calls = 0
    const client = clientWith(async () => { calls++; return reply({}) })
    for (const capability of [caps(country), { ...caps(country, true), execution_enabled: undefined }, { ...caps(country, true), actor: 'agent', agent_preview_configured: true }, caps(country === 'BR' ? 'MX' : 'BR', true)]) {
      for (const invoke of [() => client.plan({ jsonText: '{}', capabilities: capability }), () => client.confirm({ jsonText: '{}', capabilities: capability, previewId: pid }), () => client.batches({ capabilities: capability }), () => client.revert({ capabilities: capability, batchId: 8 })]) assert.throws(invoke, { code: 'execution_disabled' })
    }
    assert.throws(() => client.preview({ jsonText: '{}', capabilities: { ...caps(country), actor: 'agent', agent_preview_configured: true } }), { status: 403 })
    assert.throws(() => client.preview({ jsonText: '{}', capabilities: { ...caps(country), formats: ['csv'] } }), { code: 'unsupported_format' })
    assert.throws(() => client.preview({ file: new File(['abcd'], 'test.csv'), capabilities: { ...caps(country), max_file_bytes: 3 } }), { status: 413 })
    assert.equal(calls, 0)
    for (const status of [401, 403, 409]) {
      let confirms = 0
      const denied = clientWith(async () => { confirms++; return reply({ error: 'PRIVATE' }, status) })
      await assert.rejects(denied.confirm({ jsonText: '{}', previewId: pid, capabilities: caps(country, true) }), error => error.status === status && !error.message.includes('PRIVATE'))
      assert.equal(confirms, 1) // Idempotency conflicts are never retried by the client.
    }
  })
}

test('captured country, not a response or a changed runtime, controls a pending request', async () => {
  region('MX')
  for (const endpoint of ['capabilities', 'preview', 'plan', 'confirm', 'batches', 'revert']) {
    region('MX')
    let resolve
    const client = clientWith(async () => ({ ok: true, json: () => new Promise(done => { resolve = done }) }))
    const pending = endpoint === 'capabilities' ? client.capabilities() : client[endpoint]({ capabilities: caps('MX', true), jsonText: '{}', previewId: pid, batchId: 8 })
    await new Promise(done => setImmediate(done))
    region('BR')
    resolve(endpoint === 'capabilities' ? caps('BR', true) : endpoint === 'preview' ? previewFixture(0, 'BR') : endpoint === 'plan' ? plan('BR') : endpoint === 'batches' ? { batches: [batch] } : { ...batch, rows: plan('BR').rows })
    await assert.rejects(pending, { code: 'invalid_response' })
  }
})

test('absent/invalid context never falls back to BR or trusts the response country', async () => {
  for (const site of [null, {}, { code: 'mx' }, { country_code: 'ZZZ' }]) {
    setRegionalRuntime({ prefix: '', basename: '', admin: true, site })
    let calls = 0
    assert.equal(canAdminPreview(caps('BR')), false)
    await assert.rejects(clientWith(async () => { calls++; return reply(caps('BR')) }).capabilities(), { code: 'invalid_response' })
    assert.equal(calls, 0)
  }
  setRegionalRuntime({ prefix: '/mx', basename: '', admin: true, site: { country_code: 'MX' } })
  assert.equal(getImportCountry(), 'MX')
  assert.equal(importRegionLabels().taxId, 'RFC')
})
