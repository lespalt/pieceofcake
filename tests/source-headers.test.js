// Checks that hand-written source files open with a short description of their purpose.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { extname } from 'node:path'

const excluded = new Set(['node_modules', 'dist', '.git', '.hosting', 'frontend/assets/stores', 'frontend/public/licenses'])
const code = /^(?:\/\/\s*\S|\/\*+\s*[^*\s/])/
const markup = /^(?:<!doctype html>\s*)?<!--\s*[^\s-]/i
const headers = new Map([
  ['.js', code], ['.mjs', code], ['.cjs', code], ['.ts', code],
  ['.sh', /^#\s*\S/], ['.yml', /^#\s*\S/], ['.yaml', /^#\s*\S/],
  ['.css', /^\/\*+\s*[^*\s/]/], ['.html', markup], ['.svg', markup],
  ['.php', /^<\?php\s+(?:\/\/\s*\S|\/\*+\s*[^*\s/]|#\s*\S)/],
  ['backend/htaccess', /^#\s*\S/], ['.gitignore', /^#\s*\S/], ['.gitattributes', /^#\s*\S/]
])

test('hand-written sources start with purpose comments', () => {
  const missing = []
  function check(dir) {
    for (const entry of readdirSync(dir || '.', { withFileTypes: true })) {
      const path = dir ? dir + '/' + entry.name : entry.name
      if (excluded.has(path) || entry.name === 'node_modules') continue
      if (entry.isDirectory()) check(path)
      const header = headers.get(path) ?? headers.get(extname(entry.name))
      if (!entry.isFile() || !header) continue
      const source = readFileSync(path, 'utf8').replace(/^#![^\n]*\n/, '').trimStart()
      if (!header.test(source)) missing.push(path)
    }
  }
  check('')
  assert.deepEqual(missing, [], 'Add a purpose comment to ' + missing.join(', '))
})
