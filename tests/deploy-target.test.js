// Checks private hosting settings with a disposable configuration and no network access.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('a deployment uses the public hostname and the SFTP home independently of the connection details', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'pieceofcake-target-'))
  const previous = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = temp
  t.after(() => {
    if (previous === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = previous
    rmSync(temp, { recursive: true, force: true })
  })
  const { settings, target, targetFile } = await import('../deploy/sftp.mjs')
  assert.equal(targetFile, join(temp, 'PieceOfCake', 'hosting', 'target.json'))
  mkdirSync(settings, { recursive: true })
  assert.throws(target, /hosting:setup/)
  const config = {
    server: 'files.example.org', login: 'test', webroot: 'www/site',
    hostname: 'Cookbook.Example.org', home: '/home/example'
  }
  function read(overrides) {
    writeFileSync(targetFile, JSON.stringify({ ...config, ...overrides }))
    return target()
  }
  assert.deepEqual(read(), { ...config, hostname: 'cookbook.example.org' })
  for (const hostname of [undefined, '', 'https://example.org', 'bad..org', 'foo:443', 'test@example.org',
    "bad'.example.org", 'example.org/site', 'example.org?x', 'example.org#x', 'bad\n.example.org']) {
    assert.throws(() => read({ hostname }), /hostname/)
  }
  for (const home of [undefined, 'relative', '/home/../other', "/home/bad'", '/home/example/']) {
    assert.throws(() => read({ home }), /absolute server path/)
  }
  for (const webroot of ['/absolute', '../other', 'www/../private', 'pieceofcake-private/users', 'www\nbad']) {
    assert.throws(() => read({ webroot }), /webroot/)
  }
})
