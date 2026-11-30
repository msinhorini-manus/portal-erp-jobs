// Finite build only: no server, no deployment. Set CAS_NODE_MODULES to isolated lab dependencies.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const modules = path.resolve(process.env.CAS_NODE_MODULES || path.join(frontend, 'node_modules'))
const require = createRequire(path.join(modules, '../package.json'))
const { build } = require('esbuild')
await build({
  entryPoints: [path.join(frontend, 'tests/admin-emails-editor.fixture.jsx')],
  outfile: process.argv[2], bundle: true, format: 'iife', platform: 'browser', jsx: 'automatic',
  alias: { '@': path.join(frontend, 'src') }, define: { 'process.env.NODE_ENV': '"test"' },
  plugins: [{ name: 'explicit-fixture-dependencies', setup(builder) {
    builder.onResolve({ filter: /^[^./@]|^@[^/]+\// }, args => {
      if (args.path.startsWith('@/')) return { path: path.join(frontend, 'src', args.path.slice(2)) }
      return { path: require.resolve(args.path) }
    })
  } }],
})
console.log(`Offline editor fixture built: ${process.argv[2]}`)
