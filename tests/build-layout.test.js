// Verifies the two Vite builds keep account sign-in and private server modules in the right places.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { build } from 'vite'

for (const [mode, folder] of [['production', 'dist'], ['hosted', 'dist/hosted']]) {
  test(`${mode} builds the browser app for ${folder}`, async () => {
    // Exercise the real config without touching either on-disk build.
    const { output } = await build({
      mode, logLevel: 'silent', build: { write: false },
      plugins: [{
        name: 'check-project-layout',
        configResolved(config) {
          assert.equal(resolve(config.root), resolve('frontend'))
          assert.equal(resolve(config.publicDir), resolve('frontend/public'))
          assert.equal(resolve(config.build.outDir), resolve(folder))
          assert.equal(config.base, './')
        }
      }]
    })
    const chunks = output.filter(file => file.type === 'chunk')
    const modules = chunks.flatMap(chunk => chunk.moduleIds.map(id => id.replaceAll('\\', '/')))
    assert.ok(modules.some(id => id.endsWith('/shared/translation-validation.js')))
    assert.ok(!modules.some(id => id.includes('/backend/') || id.includes('/deploy/')))
    assert.equal(chunks.some(chunk => chunk.code.includes('./api/session')), mode === 'hosted')
  })
}
