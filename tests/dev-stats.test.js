// Checks how the development server records visits, AI outcomes and quota usage.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { EventEmitter } from 'node:events'
import { createDevStats } from '../backend/node/dev-stats.js'
import { recipeRoute } from '../backend/node/recipe-route.js'

const host = '127.0.0.1:5173'
const visit = { page: 'recipes', event: 'open', visit: true }
const input = { mode: 'text', text: 'Private recipe' }
const completed = (text, usage) => Response.json({
  status: 'completed', usage,
  output: [{ type: 'message', content: [{ type: 'output_text', text }] }]
})
const textResult = () => completed(JSON.stringify({
  name: 'Private recipe', ingredients: ['2 eggs'], steps: ['Stir.'], note: '',
  yield: '', prepMinutes: null, cookMinutes: null
}), { input_tokens: 12, output_tokens: 6, details: 'private' })

async function exchange(handler, payload, { headers, address = '127.0.0.1', method } = {}) {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload)
  const req = Readable.from(raw ? [Buffer.from(raw)] : [])
  req.socket = { remoteAddress: address }
  req.method = method || (raw ? 'POST' : 'GET')
  req.headers = { host, origin: 'http://' + host, 'content-type': 'application/json', ...headers }
  const res = new EventEmitter()
  res.setHeader = (key, value) => { res[key] = value }
  res.end = text => { res.body = JSON.parse(text) }
  await handler(req, res)
  assert.equal(res['Cache-Control'], 'no-store')
  return { status: res.statusCode, body: res.body }
}

test('only same-origin loopback clients can record a view, with no arbitrary fields or counters', async () => {
  const { route } = createDevStats({ canRead: () => true })
  for (const options of [{ address: '::1' }, { headers: { origin: 'https://other.invalid' } },
    { headers: { host: 'example.org' } }]) {
    assert.equal((await exchange(route, undefined, options)).status, 403)
    assert.equal((await exchange(route, visit, options)).status, 403)
  }
  assert.equal((await exchange(route, visit, { headers: { origin: undefined } })).status, 403)
  assert.equal((await exchange(route, visit, { headers: { 'content-type': 'text/plain' } })).status, 415)
  assert.equal((await exchange(route, visit, { method: 'PUT' })).status, 405)
  assert.equal((await exchange(route, 'x'.repeat(513))).status, 413)
  for (const bad of [null, '{', {}, { ...visit, page: '__proto__' }, { ...visit, event: 'login' },
    { ...visit, visit: 1 }, { ...visit, ai: {} }, { ...visit, page: 'recipe/123' }]) {
    assert.equal((await exchange(route, bad)).status, 400)
  }
  const { status, body } = await exchange(route, undefined, { headers: { origin: undefined } })
  assert.equal(status, 200)
  assert.equal(body.since, null)
  assert.deepEqual(body.days, {})
})

test('distinguishes visits, page views, loads and reloads, retaining 90 UTC dates', async t => {
  const first = '2026-04-04T23:59:59.999Z'
  let time = Date.parse(first)
  t.mock.method(Date, 'now', () => time)
  const { route } = createDevStats({ canRead: () => true })
  for (const data of [visit, { ...visit, event: 'reload', visit: false },
    { event: 'view', page: 'pantry', visit: false }, { event: 'view', page: 'recipe', visit: true }]) {
    assert.deepEqual(await exchange(route, data), { status: 200, body: { ok: true } })
  }
  time++
  await exchange(route, { ...visit, page: 'ingredients' })
  const { body } = await exchange(route)
  assert.equal(body.since, first)
  assert.equal(body.today, '2026-04-05')
  assert.deepEqual(body.days['2026-04-04'], {
    loads: 2, reloads: 1, visits: 2, views: { recipes: 2, pantry: 1, recipe: 1 }, ai: {}, blocked: 0
  })
  time += 89 * 86_400_000
  const latest = (await exchange(route)).body
  assert.deepEqual(Object.keys(latest.days), ['2026-04-05'])
  assert.equal(latest.since, first)
})

test('counts provider dispatches by mode and final outcome with only valid usage reports', async t => {
  let time = Date.parse('2026-04-05T00:00Z')
  t.mock.method(Date, 'now', () => time)
  const stats = createDevStats({ canRead: () => true })
  const url = 'https://example.org/private'
  const results = [
    textResult(), textResult(), textResult(),
    completed('{"name":"Omelet","ingredients":[],"steps":[]}', { input_tokens: 40, output_tokens: 0 }),
    Response.json({
      data: [{ b64_json: Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex').toString('base64') }],
      usage: { input_tokens: 10, output_tokens: 300 }
    }),
    completed('invalid recipe', { input_tokens: 8, output_tokens: 5 }),
    completed('invalid recipe', { input_tokens: -1, output_tokens: 'private' }),
    Response.json({ error: 'private' }, { status: 429 })
  ]
  const route = recipeRoute('fake', {
    stats,
    fetchPage: async () => {
      time += 500
      return { url, html: '<main><h1>Eggs</h1><h2>Ingredients</h2><p>2 eggs</p><h2>Method</h2><p>Stir.</p></main>' }
    },
    request: async () => { time += 100; return results.shift() }
  })
  for (const payload of [input, { mode: 'photo', image: 'data:image/jpeg;base64,/9j/2Q==' },
    { mode: 'link', url, region: 'de' },
    { mode: 'translate', language: 'en', name: 'Omelett', ingredients: [], steps: [] },
    { mode: 'cover', name: 'Omelett' }]) assert.equal((await exchange(route, payload)).status, 200)
  for (let i = 0; i < 3; i++) assert.equal((await exchange(route, input)).status, 502)
  const { body } = await exchange(stats.route)
  assert.deepEqual(body.quota, { used: 8, limit: 25 })
  assert.doesNotMatch(JSON.stringify(body), /private|omelet|example\.org|fake/i)
  const { ai, blocked } = body.days[body.today]
  assert.equal(blocked, 0)
  assert.deepEqual(ai.text, { ok: 1, failed: 3, ms: 400, input: 20, output: 11, reported: 2 })
  assert.deepEqual(ai.link, { ok: 1, failed: 0, ms: 100, input: 12, output: 6, reported: 1 })
  assert.deepEqual(ai.photo, ai.link)
  assert.deepEqual(ai.translate, { ok: 1, failed: 0, ms: 100, input: 40, output: 0, reported: 1 })
  assert.deepEqual(ai.cover, { ok: 1, failed: 0, ms: 100, input: 10, output: 300, reported: 1 })
})

test('validation, probes and inaccessible links consume no quota, busy and over-limit are separate', async t => {
  let time = Date.parse('2026-04-05T23:59:59.999Z')
  t.mock.method(Date, 'now', () => time)
  const stats = createDevStats({ canRead: () => true })
  const held = Promise.withResolvers()
  const entered = Promise.withResolvers()
  const route = recipeRoute('fake', {
    stats, fetchPage: async () => { throw new Error('inaccessible') },
    request: async () => { entered.resolve(); await held.promise; return textResult() }
  })
  await exchange(route)
  await exchange(route, { mode: 'text', text: '' })
  await exchange(route, { mode: 'photo', image: 'invalid' })
  await exchange(route, { mode: 'link', region: 'ca', url: 'https://example.org' })
  assert.deepEqual((await exchange(stats.route)).body.days, {})
  const first = exchange(route, input)
  await entered.promise
  assert.equal((await exchange(stats.route)).body.quota.used, 1)
  assert.equal((await exchange(route, input)).status, 429)
  held.resolve()
  await first
  for (let i = 1; i < 25; i++) assert.equal((await exchange(route, input)).status, 200)
  assert.equal((await exchange(route, input)).status, 429)
  time++
  const { body } = await exchange(stats.route)
  assert.equal(body.quota.used, 0)
  assert.equal(body.days['2026-04-05'].blocked, 2)
  assert.equal(body.days['2026-04-05'].ai.text.ok, 25)
})

test('a failed metrics write cannot invalidate the recipe or bypass its quota', async () => {
  const stats = createDevStats({ canRead: () => true })
  stats.inference = () => { throw new Error('unavailable') }
  const route = recipeRoute('fake', { stats, request: textResult })
  assert.equal((await exchange(route, input)).status, 200)
  assert.equal((await exchange(stats.route)).body.quota.used, 1)
})

test('standalone development has no privileged reader, even on loopback', async () => {
  const { route } = createDevStats()
  assert.equal((await exchange(route, visit)).status, 200)
  assert.equal((await exchange(route)).status, 403)
})
