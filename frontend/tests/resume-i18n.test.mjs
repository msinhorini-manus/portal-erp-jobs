import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import i18next from 'i18next'
import { mergeLocale } from '../src/lib/locale-overrides.js'

const require = createRequire(import.meta.url)
// Reuse Vite's installed dependency; no installation or application build.
const viteRequire = createRequire(require.resolve('vite/package.json'))
const { transformSync } = viteRequire('esbuild')
const locales = ['pt-BR', 'pt-PT', 'es-ES', 'en-US', 'es-CO']
const dictionaries = Object.fromEntries(locales.map(locale => [locale, JSON.parse(readFileSync(new URL(`../src/locales/${locale}.json`, import.meta.url), 'utf8'))]))
dictionaries['es-CO'] = mergeLocale(dictionaries['es-ES'], dictionaries['es-CO'])
const flatten = (object, prefix = '') => Object.fromEntries(Object.entries(object).flatMap(([key, value]) => typeof value === 'object' && value !== null ? Object.entries(flatten(value, `${prefix}${key}.`)) : [[`${prefix}${key}`, value]]))
const dictionariesFlat = Object.fromEntries(locales.map(locale => [locale, flatten(dictionaries[locale].resume)]))
const pageSource = readFileSync(new URL('../src/pages/ResumeBuilderPage.jsx', import.meta.url), 'utf8')
const compiled = transformSync(pageSource, { loader: 'jsx', format: 'cjs', jsx: 'automatic', sourcefile: 'ResumeBuilderPage.jsx' }).code
const translations = i18next.createInstance()
await translations.init({ lng: 'pt-BR', fallbackLng: 'pt-BR', resources: Object.fromEntries(locales.map(locale => [locale, { translation: dictionaries[locale] }])), interpolation: { escapeValue: false }, initImmediate: false })

// Original literals copied from ResumeBuilderPage.jsx before extraction.
const originalBrazilSamples = {
  title: 'Construtor de Currículo',
  subtitle: 'Crie seu currículo profissional em minutos',
  'actions.hidePreview': 'Ocultar Preview',
  'actions.showPreview': 'Mostrar Preview',
  'actions.exportPdf': 'Exportar PDF',
  'actions.save': 'Salvar',
  'actions.saving': 'Salvando...',
  'sections.personal': 'Dados Pessoais',
  'sections.summary': 'Resumo Profissional',
  'sections.experiences': 'Experiências',
  'headings.education': 'Formação Acadêmica',
  'headings.skills': 'Tecnologias e Habilidades',
  'fields.fullName': 'Nome Completo *',
  'fields.phone': 'Telefone',
  'fields.currentJob': 'Trabalho aqui atualmente',
  'help.email': 'O e-mail é gerenciado pela conta e não é alterado neste currículo.',
  'placeholders.fullName': 'João Silva',
  'placeholders.phone': '(11) 99999-9999',
  'placeholders.summary': 'Descreva sua carreira, habilidades e objetivos...',
  'placeholders.degree': 'Bacharelado',
  'add.experience': 'Adicionar Experiência',
  'add.firstExperience': 'Adicionar primeira experiência',
  'empty.languages': 'Nenhum idioma adicionado ainda',
  'proficiency.intermediate': 'Intermediário',
  'preview.name': 'Seu Nome Aqui',
  'preview.current': 'Atual',
  'preview.technologies': 'Tecnologias:',
  'errors.fullName': 'Informe nome e sobrenome.',
  'errors.createdId': 'A API não confirmou o identificador do item criado.',
  'messages.loadError': 'Não foi possível carregar o currículo. Atualize a página e tente novamente.',
  'messages.saved': 'Currículo salvo e sincronizado com sucesso!',
  'messages.saveError': 'Erro ao salvar currículo. Revise os campos e tente novamente.',
  'privacy.public': '🌐 Público',
  'privacy.makePrivate': 'Clique para tornar privado',
  'pdf.filename': 'curriculo.pdf',
  'countries.BR': 'Brasil',
}

const fixture = () => ({
  personal: { fullName: 'Ana García', email: 'ana@example.test', phone: '+1 555 987 1234', city: 'Málaga', state: 'Andalucía', country: 'España', linkedin: 'https://example.test/in/ana', github: 'https://example.test/ana', portfolio: 'https://example.test' },
  summary: 'Minha carreira — texto do candidato.',
  experiences: [{ id: 'experience-1', backendId: 1, title: 'Engenheira', company: 'Empresa do candidato', location: 'Málaga', state: 'Andalucía', country: 'España', startDate: '2024-01', endDate: '2025-02', current: true, description: 'Descrição original' }],
  education: [{ id: 'education-2', backendId: 2, degree: 'Mestrado', institution: 'Universidade original', field: 'Computação', startDate: '2020-03', endDate: '2022-07', grade: '' }],
  skills: [{ id: 'skill-3', backendId: 3, name: 'React', level: 'Avançado' }],
  certifications: [{ id: 'certification-4', backendId: 4, name: 'AWS', issuer: 'AWS', date: '2024-05', expirationDate: '', credentialId: '', url: 'https://example.test/credential', description: '' }],
  projects: [{ id: 'project-5', backendId: 5, name: 'Projeto original', description: 'Texto original do projeto', technologies: 'React', role: '', startDate: '', endDate: '', current: false, url: 'https://example.test/project', repositoryUrl: '' }],
  languages: [{ id: 'language-6', backendId: 6, name: 'Português', level: 'Intermediário', canRead: true, canWrite: true, canSpeak: true, canListen: true }],
})

function harness(locale = 'pt-BR', section = 'personal', resume = fixture(), code = 'BR') {
  const state = [true, section, false, '', false, resume]
  let cursor = 0
  const calls = []
  const failures = new Set()
  const confirmations = []
  const api = new Proxy({}, { get: (_, method) => async (...args) => {
    calls.push({ method, args })
    if (failures.has(method)) throw new Error('Erro brasileiro do servidor.')
    if (method === 'get') return { candidate: { first_name: 'Ana', last_name: 'García', country: 'España' }, experiences: [], educations: [], skills: [], certifications: [], projects: [], languages: [] }
    return {}
  } })
  let exportedFilename
  const mocks = {
    react: {
      ...React,
      useState: initial => { const index = cursor++; if (state[index] === undefined) state[index] = typeof initial === 'function' ? initial() : initial; return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value }] },
      useMemo: callback => callback(), useEffect: () => {}, useRef: () => ({ current: {} }),
    },
    '@/lib/regional-runtime.js': { getRegionalRuntime: () => ({ site: { locale, code, country_code: code } }), appFetch: async () => ({ ok: true, json: async () => ({ email: 'ana@example.test', curriculo_publico: true }) }), readCandidateCsrf: () => 'test' },
    '../services/api': { resumeAPI: api },
    '../i18n': { default: translations, __esModule: true },
    'lucide-react': Object.fromEntries(['Save', 'Download', 'Eye', 'EyeOff', 'Plus', 'Trash2'].map(name => [name, () => React.createElement('svg')])),
    jspdf: { __esModule: true, default: class {
      internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } }
      addImage() {} addPage() {} save(filename) { exportedFilename = filename }
    } },
    html2canvas: { __esModule: true, default: async () => ({ width: 210, height: 200, toDataURL: () => 'data:image/png;base64,test' }) },
  }
  const module = { exports: {} }
  vm.runInNewContext(compiled, { exports: module.exports, module, require: name => mocks[name] || require(name), Intl, Date, crypto: { randomUUID: () => 'test-id' }, window: { confirm: message => { confirmations.push(message); return true } } })
  const exports = module.exports
  return {
    exports, state, calls, failures, confirmations,
    render: () => { cursor = 0; return exports.default() },
    filename: () => exportedFilename,
  }
}
const elements = node => !node ? [] : Array.isArray(node) ? node.flatMap(elements) : typeof node === 'object' && node.props ? [node, ...elements(node.props.children)] : []
const text = node => !node ? '' : Array.isArray(node) ? node.map(text).join('') : typeof node === 'object' && node.props ? text(node.props.children) : String(node)
const sections = ['personal', 'summary', 'experiences', 'education', 'skills', 'certifications', 'projects', 'languages']

test('all five effective resume dictionaries have the same 148 keys, nonempty strings and matching placeholders', () => {
  const keys = Object.keys(dictionariesFlat['pt-BR']).sort()
  assert.equal(keys.length, 148)
  const placeholders = value => [...value.matchAll(/{{\s*([^}]+?)\s*}}/g)].map(match => match[1]).sort()
  for (const locale of locales) {
    assert.deepEqual(Object.keys(dictionariesFlat[locale]).sort(), keys, locale)
    for (const key of keys) {
      const value = dictionariesFlat[locale][key]
      assert.equal(typeof value, 'string', `${locale}:${key}`)
      assert.ok(value.trim(), `${locale}:${key}`)
      assert.deepEqual(placeholders(value), placeholders(dictionariesFlat['pt-BR'][key]), `${locale}:${key}`)
    }
  }
})

test('pt-BR preserves 36 representative original literals byte-for-byte', () => {
  const t = translations.getFixedT('pt-BR')
  for (const [key, original] of Object.entries(originalBrazilSamples)) {
    assert.equal(dictionariesFlat['pt-BR'][key], original, key)
    assert.equal(t(`resume.${key}`), original, key)
  }
  assert.equal(t('resume.items.experience', { number: 2 }), 'Experiência #2')
  assert.equal(t('resume.help.summaryCount', { count: 12 }), '12 / 1500 caracteres')
  assert.equal(t('resume.messages.deleteConfirm', { label: t('resume.delete.experience') }), 'Excluir esta experiência permanentemente do currículo?')
  assert.equal(t('resume.messages.deleted', { label: t('resume.delete.experience') }), 'esta experiência excluído com sucesso.')
})

test('regional language mapping ignores browser/global language and never mutates Admin i18n', async () => {
  await translations.changeLanguage('es-ES')
  const cases = [['pt-BR', 'pt-BR'], ['pt-PT', 'pt-PT'], ['es-MX', 'es-ES'], ['es-AR', 'es-ES'], ['es-CL', 'es-ES'], ['es-CO', 'es-CO'], ['es-ES', 'es-ES'], ['en-US', 'en-US']]
  for (const [siteLocale, mapped] of cases) {
    const editor = harness(siteLocale)
    assert.equal(editor.exports.getResumeLocale(siteLocale), mapped)
    const tree = editor.render()
    const html = renderToStaticMarkup(tree)
    assert.ok(html.includes(dictionariesFlat[mapped].title), siteLocale)
    assert.equal(tree.props.lang, siteLocale)
    assert.equal(translations.language, 'es-ES')
  }
  const config = readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8')
  assert.match(config, /import ptPT from '\.\/locales\/pt-PT\.json'/)
  assert.match(config, /'pt-PT': \{ translation: ptPT \}/)
  assert.match(config, /supportedLngs: \[[^\]]*'pt-PT'/)
  assert.match(config, /fallbackLng: 'pt-BR'/)
  assert.match(pageSource, /getRegionalRuntime\(\)\.site/)
  assert.match(pageSource, /i18n\.getFixedT\(mappedLocale\)/)
  assert.doesNotMatch(pageSource, /changeLanguage\(|navigator\.language|localStorage/)
})

test('all eight editor sections and the PDF preview render in all five languages without raw translation keys', () => {
  for (const locale of locales) {
    for (const section of sections) {
      const tree = harness(locale, section).render()
      const html = renderToStaticMarkup(tree)
      assert.doesNotMatch(html, /\bresume\.[a-zA-Z]/, `${locale}:${section}`)
      assert.ok(html.includes('Ana García'))
      assert.ok(html.includes('Minha carreira — texto do candidato.'))
      assert.ok(html.includes('Descrição original'))
      assert.ok(html.includes('Projeto original'))
      assert.ok(html.includes(dictionariesFlat[locale]['preview.current']))
      assert.ok(html.includes(dictionariesFlat[locale]['proficiency.advanced']))
      assert.ok(html.includes(dictionariesFlat[locale]['proficiency.intermediate']))
      const months = elements(tree).filter(node => node.type === 'input' && node.props.type === 'month')
      for (const month of months) assert.match(month.props.value, /^\d{4}-\d{2}$/)
      const selects = elements(tree).filter(node => node.type === 'select')
      for (const select of selects) {
        const options = elements(select.props.children).filter(node => node.type === 'option')
        assert.ok(options.some(option => option.props.value === select.props.value))
      }
    }
  }
})

test('empty states, placeholders and locale-specific country defaults are translated without changing candidate data', () => {
  const cases = [['pt-BR', 'BR'], ['pt-PT', 'PT'], ['es-MX', 'MX'], ['es-AR', 'AR'], ['es-CL', 'CL'], ['es-CO', 'CO'], ['es-ES', 'ES'], ['en-US', 'US']]
  for (const [locale, code] of cases) {
    const editor = harness(locale, 'personal', undefined, code)
    editor.state[5] = undefined
    let tree = editor.render()
    assert.equal(editor.state[5].personal.country, translations.getFixedT(editor.exports.getResumeLocale(locale))(`resume.countries.${code}`))
    assert.ok(renderToStaticMarkup(tree).includes(dictionariesFlat[editor.exports.getResumeLocale(locale)]['preview.name']))
    for (const section of sections.slice(2)) {
      editor.state[1] = section
      tree = editor.render()
      const html = renderToStaticMarkup(tree)
      const emptyKey = section === 'skills' ? 'empty.skills' : `empty.${section}`
      assert.ok(html.includes(dictionariesFlat[editor.exports.getResumeLocale(locale)][emptyKey]), `${locale}:${section}`)
    }
  }
})

test('dates use Intl with the actual site locale, retain Brazil ISO output and handle empty dates', () => {
  const { formatResumeMonth } = harness().exports
  assert.equal(formatResumeMonth('2024-01', 'pt-BR'), '2024-01')
  for (const locale of ['pt-PT', 'es-MX', 'es-AR', 'es-CL', 'es-CO', 'es-ES', 'en-US']) {
    assert.equal(formatResumeMonth('2024-01', locale), new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date('2024-01-01T00:00:00Z')))
    assert.equal(formatResumeMonth('', locale), '')
    assert.equal(formatResumeMonth('2024-99', locale), '2024-99')
  }
})

test('PDF export uses the translated filename and the already-translated preview', async () => {
  for (const locale of locales) {
    const editor = harness(locale)
    const tree = editor.render()
    const button = elements(tree).find(node => node.type === 'button' && text(node) === dictionariesFlat[locale]['actions.exportPdf'])
    assert.ok(button)
    button.props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(editor.filename(), dictionariesFlat[locale]['pdf.filename'])
  }
})

test('saving in every locale preserves canonical proficiency values, ISO dates and user-authored content', async () => {
  for (const locale of locales) {
    const editor = harness(locale)
    const tree = editor.render()
    const save = elements(tree).find(node => node.type === 'button' && text(node) === dictionariesFlat[locale]['actions.save'])
    await save.props.onClick()
    const call = method => editor.calls.find(item => item.method === method)
    assert.equal(call('update').args[0].professional_summary, 'Minha carreira — texto do candidato.')
    assert.equal(call('update').args[0].country, 'España')
    assert.equal(call('updateExperience').args[1].start_date, '2024-01-01')
    assert.equal(call('updateExperience').args[1].description, 'Descrição original')
    assert.equal(call('updateExperience').args[1].end_date, null)
    assert.equal(call('updateSkill').args[1].proficiency_level, 3)
    assert.equal(call('updateLanguage').args[1].proficiency, 'Intermediário')
    assert.equal(editor.state[3], dictionariesFlat[locale]['messages.saved'])
  }
})

test('validation and confirmation messages are localized, while existing pt-BR wording stays identical', async () => {
  for (const locale of locales) {
    const data = fixture()
    data.personal.fullName = 'Ana'
    const editor = harness(locale, 'personal', data)
    const save = elements(editor.render()).find(node => node.type === 'button' && text(node) === dictionariesFlat[locale]['actions.save'])
    await save.props.onClick()
    assert.equal(editor.state[3], dictionariesFlat[locale]['errors.fullName'])
  }
})

test('delete confirmations and outcomes are translated for all six item types', async () => {
  const itemSections = { experiences: 'experience', education: 'education', skills: 'skill', certifications: 'certification', projects: 'project', languages: 'language' }
  for (const locale of locales) {
    const t = translations.getFixedT(locale)
    for (const [section, key] of Object.entries(itemSections)) {
      const editor = harness(locale, section)
      const remove = elements(editor.render()).find(node => node.type === 'button' && /text-red-/.test(node.props.className))
      remove.props.onClick()
      await new Promise(resolve => setImmediate(resolve))
      const label = t(`resume.delete.${key}`)
      assert.equal(editor.confirmations[0], t('resume.messages.deleteConfirm', { label }))
      assert.equal(editor.state[3], t('resume.messages.deleted', { label }))
      assert.equal(editor.state[5][section].length, 0)
    }
  }
})

test('privacy toggle messages follow the regional locale', async () => {
  for (const locale of locales) {
    const editor = harness(locale)
    const toggle = elements(editor.render()).find(node => node.type === 'button' && node.props.title === dictionariesFlat[locale]['privacy.makePublic'])
    assert.ok(toggle)
    await toggle.props.onClick()
    assert.equal(editor.state[3], dictionariesFlat[locale]['messages.nowPublic'])
  }
})

test('server error text stays legacy-identical only in Brazil and is localized everywhere else', async () => {
  for (const locale of locales) {
    const editor = harness(locale)
    editor.failures.add('update')
    const save = elements(editor.render()).find(node => node.type === 'button' && text(node) === dictionariesFlat[locale]['actions.save'])
    await save.props.onClick()
    assert.equal(editor.state[3], locale === 'pt-BR' ? 'Erro brasileiro do servidor.' : dictionariesFlat[locale]['messages.saveError'])
  }
})

test('no obvious Portuguese UI literals remain outside comments; all static resume translation keys exist', () => {
  const withoutComments = pageSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const obviousPortuguese = /\b(?:Salvar|Salvando|Adicionar|Experiência|Experiências|Formação|Idiomas|Baixar|Remover|Atual|Básico|Intermediário|Avançado|Currículo|Descrição|Nenhuma|Nenhum|Telefone|Tecnologias|Certificações)\b/u
  assert.doesNotMatch(withoutComments, obviousPortuguese)
  for (const match of pageSource.matchAll(/t\('resume\.([^']+)'/g)) assert.ok(match[1] in dictionariesFlat['pt-BR'], match[1])
  // Form controls must use storage values, not formatted dates/translated enums.
  assert.doesNotMatch(pageSource, /value=\{(?:formatResumeMonth|translatedProficiency)\(/)
})


test('effective Colombian strings never mention currículum/CV and the PDF is hoja-de-vida.pdf', async () => {
  const effective = flatten(dictionaries['es-CO'])
  for (const [key, value] of Object.entries(effective)) assert.doesNotMatch(value, /currículum|currículos|\bCV\b/i, key)
  assert.equal(dictionariesFlat['es-CO']['privacy.private'], '🔒 Privada')
  assert.equal(dictionariesFlat['es-CO']['privacy.makePrivate'], 'Haga clic para hacerla privada')
  assert.equal(dictionariesFlat['es-CO']['pdf.filename'], 'hoja-de-vida.pdf')
  const editor = harness('es-CO', 'personal', fixture(), 'CO')
  const html = renderToStaticMarkup(editor.render())
  assert.doesNotMatch(html, /currículum|\bCV\b/i)
  const button = elements(editor.render()).find(node => node.type === 'button' && text(node) === dictionariesFlat['es-CO']['actions.exportPdf'])
  button.props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(editor.filename(), 'hoja-de-vida.pdf')
})

test('English strings use resume, Spanish readonly uses currículums, and nav CV remains valid outside CO', () => {
  for (const [key, value] of Object.entries(flatten(dictionaries['en-US']))) assert.doesNotMatch(value, /\bCV\b/, key)
  assert.equal(dictionaries['en-US'].nav.register_cv, 'Upload your resume free')
  assert.match(dictionaries['es-ES'].adminApplications.readonly, /currículums/)
  assert.equal(dictionaries['es-ES'].nav.register_cv, 'Registrar CV Gratis')
  const config = readFileSync(new URL('../src/i18n.js', import.meta.url), 'utf8')
  assert.match(config, /'es-CO': \{ translation: mergeLocale\(esES, esCO\) \}/)
})
