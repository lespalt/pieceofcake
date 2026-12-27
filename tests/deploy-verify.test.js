// Tests the deployment verifier against simulated admin responses and access violations.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Use a disposable hosting folder and an in-memory server for every check.
test('verification requires only admin and refuses cookbook access or missing prompts', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'pieceofcake-verify-'))
  const previous = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = temp
  t.after(() => {
    if (previous === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = previous
    rmSync(temp, { recursive: true, force: true })
  })
  const { settings } = await import('../deploy/sftp.mjs')
  assert.ok(settings.startsWith(temp))
  const { adminPasswordFile, digest } = await import('../deploy/release.mjs')
  const { verify: verifySite } = await import('../deploy/publish.mjs')
  const url = 'https://cookbook.example.org/pieceofcake/'
  const verify = verifySite.bind(null, { hostname: 'cookbook.example.org' })
  mkdirSync(settings, { recursive: true })
  writeFileSync(adminPasswordFile, 'admin fixture')
  const active = 'c'.repeat(24)
  let leak = false, modelStatus = 200, missing = false, publicAssets = false, badType = false
  const sessions = new Map(), logins = [], checked = []
  const models = { text: 'text', link: 'text', photo: 'photo', translate: 'translation', cover: 'image' }
  t.mock.method(globalThis, 'fetch', async (address, options) => {
    assert.ok(address.startsWith(url))
    assert.equal(options.redirect, 'manual')
    const path = address.slice(url.length)
    const { cookie, origin, 'X-Piece-Check': check } = options.headers ?? {}
    const user = sessions.get(cookie)
    if (path === 'login') {
      const username = options.body.get('username')
      assert.equal(username, 'admin')
      assert.equal(options.body.get('password'), username + ' fixture')
      assert.equal(origin, new URL(url).origin)
      assert.equal(sessions.size, 0)
      logins.push(username)
      const id = 'PieceOfCake=' + logins.length
      sessions.set(id, username)
      return new Response(null, { status: 303, headers: { 'set-cookie': id + '; Secure; HttpOnly; SameSite=Lax' } })
    }
    if (!user) {
      if (!path) return new Response('<input name="username"><input name="password">', { headers: { 'cache-control': 'no-store' } })
      if (publicAssets && path.startsWith('assets/')) return new Response('public')
      return new Response(null, { status: 401 })
    }
    if (path === 'logout') {
      sessions.delete(cookie)
      return new Response(null, { status: 303 })
    }
    if (!path) {
      const html = '<main id="admin-panel"><link href="./assets/app.css"><script src="./assets/app.js"></script>'
      return new Response(html, { headers: { 'x-piece-release': active } })
    }
    if (path.startsWith('assets/')) {
      const asset = 'x'.repeat(120)
      const type = path.endsWith('.js') ? 'text/javascript' : 'text/css'
      return new Response(asset, { headers: { etag: digest(asset), 'content-type': badType ? 'text/plain' : type + '; charset=utf-8' } })
    }
    if (path === 'api/kitchen' || path.startsWith('api/photos/')) return new Response(null, { status: leak ? 200 : 403 })
    if (path === 'api/session') return Response.json({ username: user, admin: true, id: null })
    if (path === 'api/recipe' && origin === 'https://example.invalid') return new Response(null, { status: 403 })
    assert.equal(options.method ?? 'GET', 'GET')
    if (path === 'api/recipe' && !check) return Response.json({ enabled: true })
    checked.push(user + '/' + path)
    if (path === 'api/stats') return Response.json({ days: {}, quota: { limit: 25 } })
    if (path === 'api/admin/accounts') return Response.json({ members: ['member'] })
    if (path === 'api/admin/models') return Response.json({ models })
    if (path === 'api/admin/logs') return Response.json({ events: [] })
    if (path === 'api/admin/prompts') return Response.json({
      prompts: Object.entries(models).filter(([task]) => !missing || task !== 'photo')
        .map(([task, model]) => ({ task, model, prompt: 'fixture' }))
    })
    if (path === 'api/recipe' && check === 'models') {
      return Response.json({ enabled: true, models: { text: 200, image: modelStatus, photo: 200, translation: 200 } })
    }
    assert.fail('Unexpected verification path')
  })
  await verify(active, true, true)
  assert.equal(sessions.size, 0)
  assert.deepEqual(logins, ['admin'])
  for (const path of ['api/stats', 'api/admin/accounts', 'api/admin/models', 'api/admin/logs', 'api/admin/prompts', 'api/recipe']) {
    assert.ok(checked.includes('admin/' + path))
  }
  publicAssets = true
  await assert.rejects(verify(active, true), /expected 401/)
  assert.equal(sessions.size, 0)
  publicAssets = false
  badType = true
  await assert.rejects(verify(active, true), /Incorrect media type/)
  assert.equal(sessions.size, 0)
  badType = false
  leak = true
  await assert.rejects(verify(active, true), /expected 403/)
  assert.equal(sessions.size, 0)
  leak = false
  missing = true
  await assert.rejects(verify(active, true), /prompts unavailable/)
  assert.equal(sessions.size, 0)
  missing = false
  modelStatus = 404
  await assert.rejects(verify(active, true, true), /confirm all configured models/)
  assert.equal(sessions.size, 0)
  assert.deepEqual(logins, Array(6).fill('admin'))
})
