import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setRegionalRuntime, getRegionalRuntime } from '../src/lib/regional-runtime.js'

const source = await readFile(new URL('../src/pages/admin/AdminEmailsContent.jsx', import.meta.url), 'utf8')
const helper = source.match(/function formatSiteDate\(value\) \{[\s\S]*?\n\}\n/)[0]
const formatSiteDate = new Function('getRegionalRuntime', `${helper}; return formatSiteDate`)(getRegionalRuntime)

test('email dates use the server site locale and timezone, never browser timezone or raw UTC', () => {
  for (const [locale, timezone] of [['pt-BR', 'America/Sao_Paulo'], ['en-US', 'America/New_York'], ['es-ES', 'America/Argentina/Buenos_Aires']]) {
    setRegionalRuntime({ prefix: '/br', basename: '', site: { locale, timezone } })
    const value = '2026-11-25T02:30:00Z'
    const expected = new Intl.DateTimeFormat(locale, { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
    assert.equal(formatSiteDate(value), expected)
    assert.notEqual(formatSiteDate(value), value)
    for (const invalid of [null, '', 'invalidZ', '2026-11-25T02:30:00']) assert.equal(formatSiteDate(invalid), '—')
  }
  for (const site of [null, {}, { locale: 'pt-BR', timezone: 'invalid' }]) {
    setRegionalRuntime({ prefix: '/br', basename: '', site })
    assert.equal(formatSiteDate('2026-11-25T02:30:00Z'), '—')
  }
  assert.match(source, /<time[^>]*dateTime=\{item\.created_at\}>\{formatSiteDate\(item\.created_at\)\}<\/time>/)
  assert.match(source, /formatSiteDate\(v\.published_at \|\| v\.created_at\)/)
})
