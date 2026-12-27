// Checks how tabs protect pending changes and requests when an account switches or expires.
import test from 'node:test'
import assert from 'node:assert/strict'
import { accountScope } from '../frontend/session.js'
import { accountSync } from '../frontend/account-sync.js'

const member = { username: 'alex', id: 'a'.repeat(32), admin: false }
const admin = { username: 'admin', id: null, admin: true }
const empty = { recipes: [], favorites: [], groceries: [], pantry: [] }

test('a tab only resumes pending changes for its original account ID', async () => {
  const saved = new Map()
  const storage = {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key)
  }
  function client(user) {
    const scope = accountScope(user, assert.fail, async (path, options) => {
      assert.equal(options.headers.get('X-Piece-Account'), user.id)
      if (options.method === 'POST') return new Response(null, { status: 503 })
      return Response.json({ kitchen: empty, version: 0 })
    })
    return accountSync({
      storage, request: scope.request, key: scope.key('pending'),
      apply() {}, busy: () => false, status() {}
    })
  }
  const a = client(member)
  const next = { ...await a.start(), pantry: ['private'] }
  a.save(next)
  assert.equal(await a.refresh(), 'offline')
  assert.equal(saved.size, 1)
  assert.deepEqual(await client({ ...member, id: 'b'.repeat(32) }).start(), empty)
  assert.deepEqual(await client(member).start(), next)
  assert.notEqual(accountScope(member).key('device'), accountScope(admin).key('device'))
  assert.equal(accountScope(null).key('device'), 'device')
})

test('all member requests use the ID this tab opened with, keeping existing request metadata', async () => {
  const scope = accountScope(member, assert.fail, async (path, options) => {
    assert.equal(options.headers.get('X-Piece-Account'), member.id)
    assert.equal(options.headers.get('Content-Type'), 'application/json')
    return new Response(null, { status: path === './api/recipe' ? 403 : 200 })
  })
  for (const path of ['kitchen', 'photos', 'recipe', 'stats']) {
    await scope.request('./api/' + path, { headers: { 'Content-Type': 'application/json', 'X-Piece-Account': 'stale' } })
  }
  assert.equal(scope.signal.aborted, false, 'disabled AI does not end a member session')
  assert.throws(() => accountScope({ ...admin, id: member.id }))
  assert.throws(() => accountScope({ ...member, id: null }))
  assert.throws(() => accountScope({ ...member, username: 'admin' }))
})

test('an expired or switched session cancels in-flight calls and blocks further reads and writes', async () => {
  for (const [identity, path, status] of [
    [member, './api/kitchen?since=2', 401],
    [member, './api/kitchen', 403],
    [member, './api/photos', 403],
    [admin, './api/admin/prompts', 403],
    [admin, './api/stats', 401]
  ]) {
    let expired = 0, requests = 0, pending
    const scope = accountScope(identity, () => expired++, async (path, options) => {
      requests++
      if (identity.admin) assert.equal(options.headers, undefined)
      if (requests === 1) pending = options.signal
      return new Response(null, { status: requests === 1 ? 200 : status })
    })
    await scope.request(path, { signal: AbortSignal.timeout(10000) })
    assert.equal(pending.aborted, false)
    await scope.request(path)
    assert.ok(pending.aborted)
    assert.equal(expired, 1)
    await assert.rejects(scope.request(path, { method: 'POST' }), { name: 'AbortError' })
    assert.equal(requests, 2)
  }
})
