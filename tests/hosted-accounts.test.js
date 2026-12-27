// Tests the hosted API for account isolation, admin settings and migration of the shared cookbook.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest } from '../deploy/release.mjs'
import { available, demo, startHosted } from './helpers/hosted-server.js'

const admins = ['api/stats', 'api/admin/accounts', 'api/admin/models', 'api/admin/model-options',
  'api/admin/prompts', 'api/admin/logs', 'api/admin/costs']
const modelCheck = { 'X-Piece-Check': 'models' }
const pageEvent = { page: 'recipes', event: 'open', visit: true }
const empty = { version: 0, kitchen: { recipes: [], groceries: [], favorites: [], pantry: [] } }
const image = readFileSync('frontend/assets/stores/super-c.jpg')
const photo = digest(image)
const kitchen = {
  recipes: [{ id: '1-2-3', name: 'Private recipe', ingredients: ['Rice'], steps: [], swaps: {}, photo }],
  groceries: [{ name: 'blueberries', sources: [] }], favorites: ['lemon'], pantry: ['flour']
}

async function setup(t, options) {
  const { url, home, close } = await startHosted(options)
  t.after(close)
  const origin = new URL(url).origin
  async function request(path, status, session = {}, data, headers = {}) {
    const form = data instanceof URLSearchParams
    const binary = Buffer.isBuffer(data)
    const { cookie, id } = session
    const response = await fetch(url + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { origin, ...(cookie && { cookie }), ...(id && { 'X-Piece-Account': id }),
        ...(!form && data && { 'Content-Type': binary ? 'image/jpeg' : 'application/json' }), ...headers },
      body: form || binary ? data : JSON.stringify(data),
      redirect: 'manual', signal: AbortSignal.timeout(10000)
    })
    assert.equal(response.status, status, path + ' returned HTTP ' + response.status + ', expected ' + status)
    return response
  }
  async function login(username, password, expected = 303) {
    const fields = new URLSearchParams({ password })
    if (username !== undefined) fields.set('username', username)
    const response = await request('login', expected, {}, fields)
    if (expected !== 303) return
    assert.equal(response.headers.get('location'), '/pieceofcake/')
    const line = response.headers.getSetCookie().findLast(cookie => cookie.startsWith('PieceOfCake='))
    assert.match(line, /;\s*secure/i)
    assert.match(line, /;\s*httponly/i)
    assert.match(line, /;\s*samesite=lax/i)
    const cookie = line.split(';')[0]
    const session = await (await request('api/session', 200, { cookie })).json()
    const admin = username === 'admin'
    if (admin) assert.equal(session.id, null)
    else assert.match(session.id, /^[a-f0-9]{32}$/)
    assert.deepEqual(session, { username, admin, id: session.id })
    return { cookie, id: session.id }
  }
  const members = async (admin, data, status = 200) =>
    (await request('api/admin/accounts', status, admin, data)).json()
  const load = async session => (await request('api/kitchen', 200, session)).json()
  return { home, request, login, members, load }
}

test('hosted accounts restrict administration to the admin and cooking to members', { skip: !available }, async t => {
  const { home, request, login, members } = await setup(t)
  const response = await request('', 200)
  const policy = response.headers.get('content-security-policy')
  assert.match(policy, /\bscript-src 'self';/)
  assert.match(policy, /\bworker-src 'none';/)
  const loginPage = await response.text()
  assert.match(loginPage, /name="username"[^>]+required/)
  assert.doesNotMatch(loginPage, /household/i)
  assert.match(await (await request('', 200, { cookie: 'CakeLanguage=de' })).text(), /Anmelden/)
  assert.match(await (await request('', 200, { cookie: 'CakeLanguage=fr' })).text(), /Se connecter/)
  for (const path of [...admins, 'api/session', 'api/kitchen']) await request(path, 401)
  await request('api/recipe', 401, {}, undefined, modelCheck)

  for (const name of [undefined, '', 'household', 'admin', 'never-record-this-name']) await login(name, demo.member, 401)
  const member = await login(demo.username, demo.member)
  for (const path of admins) await request(path, 403, member)
  await request('api/recipe', 403, member, undefined, modelCheck)
  await request('api/admin/accounts', 403, member, { action: 'remove', username: demo.username })
  await request('api/admin/models', 403, member, { models: {} })
  assert.deepEqual(await (await request('api/recipe', 200, member)).json(), { enabled: false })
  await request('api/stats', 403, member, pageEvent, { origin: 'https://other.invalid' })
  await request('api/stats', 200, member, pageEvent)
  const admin = await login('admin', demo.admin)
  const stats = await (await request('api/stats', 200, admin)).json()
  assert.equal(stats.days[stats.today].visits, 1)
  assert.deepEqual(stats.days[stats.today].views, { recipes: 1 })
  assert.deepEqual(await (await request('api/recipe', 200, admin, undefined, modelCheck)).json(), { enabled: false })
  for (const session of [admin, { ...admin, id: member.id }]) {
    await request('api/kitchen', 403, session)
    await request('api/kitchen', 403, session, empty)
    await request('api/photos/' + photo, 403, session)
    await request('api/photos', 403, session, image)
    await request('api/recipe', 403, session, { mode: 'text', text: 'Rice' })
    await request('api/stats', 403, session, pageEvent)
  }
  assert.deepEqual(await members(admin), { members: [demo.username] })
  const create = { action: 'create', username: 'testcook', password: 'testing-cookbook-1' }
  await request('api/admin/accounts', 403, admin, create, { origin: 'https://other.invalid' })
  await members(admin, { ...create, admin: true }, 400)
  await members(admin, { ...create, id: member.id }, 400)
  await members(admin, { ...create, username: 'admin' }, 400)

  const settings = async (data, status = 200) =>
    (await request('api/admin/models', status, admin, data)).json()
  const { models, defaults } = await settings()
  assert.deepEqual(models, defaults)
  assert.deepEqual(Object.keys(models).sort(), ['cover', 'link', 'photo', 'text', 'translate'])
  assert.equal((await settings({ models: { ...models, text: models.cover } }, 400)).code, 'INVALID_MODEL')
  assert.equal((await settings({ models: { ...models, photo: 'gpt-4-fixture' } }, 400)).code, 'INVALID_MODEL')
  assert.equal((await settings({ models: { ...models, photo: 'gpt-4.1' } }, 422)).code, 'UNAVAILABLE_MODEL')
  await request('api/admin/model-options', 503, admin)
  assert.deepEqual((await settings()).models, defaults)
  // Simulate an existing custom selection after the provider became unavailable.
  const path = join(home, 'models.json')
  writeFileSync(path, JSON.stringify({ translate: 'gpt-4-fixture' }))
  const legacy = await settings()
  assert.equal(legacy.models.translate, 'gpt-4-fixture')
  assert.equal(legacy.capabilities['gpt-4-fixture'], null)
  assert.equal(legacy.efforts.translate, undefined)
  const { prompts } = await (await request('api/admin/prompts', 200, admin)).json()
  assert.deepEqual([...new Set(prompts.map(p => p.task))].sort(), Object.keys(models).sort())
  for (const prompt of prompts) {
    assert.ok(prompt.prompt.trim())
    assert.equal(prompt.model, prompt.task === 'translate' ? 'gpt-4-fixture' : defaults[prompt.task])
  }
  await request('api/admin/prompts', 405, admin, { prompts: [] })
  assert.deepEqual((await settings({ models: defaults })).models, defaults)
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { translate: 'gpt-4-fixture' }, 'legacy file survives rollback')
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'inference.json'), 'utf8')), {})
  assert.deepEqual((await settings()).models, defaults)
  await request('logout', 303, member, new URLSearchParams())
  await request('api/session', 401, member)
  const { events } = await (await request('api/admin/logs', 200, admin)).json()
  assert.ok(events.some(e => e.event === 'login-failed' && !e.username))
  assert.ok(events.some(e => e.event === 'login' && e.username === 'admin'))
  assert.ok(events.some(e => e.event === 'logout' && e.username === demo.username))
  assert.doesNotMatch(JSON.stringify(events), /never-record-this-name|demo-member|demo-admin/)
  await request('api/admin/logs', 405, admin, {})
  await request('logout', 303, admin, new URLSearchParams())
  for (const path of admins) await request(path, 401, admin)
})

test('only admins can compare costs, sync reporting and save a monthly warning', { skip: !available }, async t => {
  const { request, home, login } = await setup(t)
  const path = 'api/admin/costs'
  const member = await login(demo.username, demo.member)
  const admin = await login('admin', demo.admin)
  const warning = { action: 'warning', cents: 850 }
  const refresh = { action: 'refresh' }
  await request(path, 403, member, refresh)
  await request(path, 403, member, warning)
  await request(path, 403, admin, warning, { origin: 'https://other.invalid' })
  for (const invalid of [-1, 0, 0.1, 100000000, '2', true]) {
    await request(path, 400, admin, { ...warning, cents: invalid })
  }
  await request(path, 400, admin, { ...refresh, project_id: 'proj_other' })
  await request(path, 400, admin, { action: 'warning' })
  const get = async data => (await request(path, 200, admin, data)).json()
  const start = await get()
  assert.equal(start.billing.status, 'unconfigured')
  assert.deepEqual(start.billing.days, {})
  assert.deepEqual(start.estimates, {})
  assert.equal(start.budgetCents, null)
  assert.equal((await get(refresh)).billing.status, 'unconfigured')
  assert.equal((await get(warning)).budgetCents, 850)
  assert.equal((await get()).budgetCents, 850)
  assert.equal((await get({ ...warning, cents: null })).budgetCents, null)
  writeFileSync(join(home, 'cost-warning.json'), 'invalid')
  assert.equal((await get()).budgetCents, null)
  // The key file is deliberately invalid. No outside request can be made.
  writeFileSync(join(home, 'openai-admin.key'), 'invalid-private-secret')
  writeFileSync(join(home, 'openai-costs.json'), '{"project_id":"proj_sensitive"}')
  const bad = await get(refresh)
  assert.equal(bad.billing.status, 'invalid')
  assert.doesNotMatch(JSON.stringify(bad), /private-secret|proj_sensitive/)
  const saved = { ...kitchen, recipes: [{ ...kitchen.recipes[0], photo: null }] }
  await request('api/kitchen', 200, member, { version: 0, kitchen: saved })
  await request('api/kitchen', 409, member, { version: 0, kitchen: saved })
  await request('api/kitchen', 200, member, { version: 1, kitchen: saved })
  const after = await get()
  assert.equal(after.estimates[after.today].recipes, 1)
  assert.doesNotMatch(JSON.stringify(after), /Private recipe|blueberries|Rice|1-2-3/)
  const old = { since: start.today, days: { [start.today]: { ai: { text: { ok: 2, failed: 1 } } } } }
  writeFileSync(join(home, 'stats.json'), JSON.stringify(old))
  assert.equal((await get()).estimates[start.today].legacy, 3)
})

test('admin effort and image quality settings persist and match every request template', { skip: !available }, async t => {
  const { home, request, login } = await setup(t)
  const admin = await login('admin', demo.admin)
  const settings = async (data, status = 200) =>
    (await request('api/admin/models', status, admin, data)).json()
  const logs = async () => (await (await request('api/admin/logs', 200, admin)).json()).events
  const initial = await settings()
  const { models, defaultEfforts, defaultQuality, capabilities } = initial
  assert.deepEqual(initial.efforts, { text: 'low', photo: 'low', link: 'low', translate: 'medium' })
  assert.deepEqual(initial.efforts, defaultEfforts)
  assert.equal(initial.quality, 'low')
  assert.equal(initial.quality, defaultQuality)
  assert.deepEqual(capabilities[models.translate].efforts, ['none', 'low', 'medium', 'high', 'xhigh', 'max'])
  assert.deepEqual(capabilities[models.cover].qualities, ['auto', 'low', 'medium', 'high', 'xhigh', 'max'])
  const efforts = { text: 'none', photo: 'high', link: 'max', translate: 'xhigh' }
  const payload = { models, efforts, quality: 'medium' }
  for (const bad of [false, 'unknown', { low: true }, { ...efforts, photo: 'auto' }, { ...efforts, cover: 'low' }]) {
    assert.equal((await settings({ ...payload, efforts: bad }, 400)).code, 'INVALID_EFFORT')
  }
  for (const bad of ['none', null, [], 'invalid']) {
    assert.equal((await settings({ ...payload, quality: bad }, 400)).code, 'INVALID_QUALITY')
  }
  assert.equal((await settings({ ...payload, capabilities: {} }, 400)).code, 'INVALID_MODEL')
  assert.deepEqual(await settings(), initial)
  // Changing only effort or quality must work offline and create an audit event.
  const saved = await settings(payload)
  assert.deepEqual(saved.efforts, efforts)
  assert.equal(saved.quality, 'medium')
  assert.deepEqual(await settings(), saved)
  assert.deepEqual(await settings({ models }), saved, 'older model-only saves preserve applicable controls')
  assert.equal((await logs()).filter(e => e.event === 'models').length, 1)
  const { prompts } = await (await request('api/admin/prompts', 200, admin)).json()
  for (const { task, request: body } of prompts) {
    assert.equal(body.model, models[task])
    assert.equal(body.reasoning?.effort, efforts[task])
    assert.equal(body.quality, task === 'cover' ? payload.quality : undefined)
  }
  assert.equal((await settings({ ...payload, quality: 'max' })).quality, 'max')
  assert.equal((await logs()).filter(e => e.event === 'models').length, 2)
  assert.deepEqual(await settings({ models, efforts: defaultEfforts, quality: defaultQuality }), initial)
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'inference.json'), 'utf8')), {})
})

test('server rejects incompatible controls and restores defaults when OpenAI is unavailable', { skip: !available }, async t => {
  const { home, request, login } = await setup(t)
  const admin = await login('admin', demo.admin)
  const settings = async (data, status = 200) =>
    (await request('api/admin/models', status, admin, data)).json()
  const initial = await settings()
  // Existing hosted overrides should be usable even before refreshing the catalog.
  const path = join(home, 'models.json')
  writeFileSync(path, JSON.stringify({ translate: 'gpt-4.1', photo: 'gpt-4.1', text: 'gpt-4.1', link: 'gpt-4.1' }))
  assert.deepEqual((await settings()).efforts, {})
  writeFileSync(path, JSON.stringify({
    translate: 'gpt-4.1', photo: 'gpt-5.5-pro', link: 'gpt-6-astra', cover: 'gpt-image-2'
  }))
  const { models, efforts, quality, capabilities } = await settings()
  assert.deepEqual(efforts, { text: 'low', photo: 'medium', link: 'low' })
  assert.deepEqual(capabilities[models.translate].efforts, [])
  assert.deepEqual(capabilities[models.cover].qualities, ['auto', 'low', 'medium', 'high'])
  const payload = { models, efforts, quality }
  for (const invalid of [{ translate: 'low' }, { photo: 'low' }, { link: 'none' }]) {
    const result = await settings({ ...payload, efforts: { ...efforts, ...invalid } }, 400)
    assert.equal(result.code, 'INVALID_EFFORT')
  }
  assert.equal((await settings({ ...payload, quality: 'xhigh' }, 400)).code, 'INVALID_QUALITY')
  assert.equal((await settings({ ...payload, quality: 'auto' })).quality, 'auto')
  assert.deepEqual(await settings({ models: initial.defaults, efforts: initial.defaultEfforts, quality: initial.defaultQuality }), initial)
  assert.deepEqual(await settings(), initial)
})

test('only sessions of the same account share cookbook data, photos and revision numbers', { skip: !available }, async t => {
  const { request, login, members, load } = await setup(t)
  const admin = await login('admin', demo.admin)
  // "household" is now an ordinary username, including on clean installations.
  const create = { action: 'create', username: 'household', password: 'testing-cookbook-1' }
  assert.deepEqual(await members(admin, create), { members: [demo.username, create.username] })
  const first = await login(create.username, create.password)
  const second = await login(create.username, create.password)
  const other = await login(demo.username, demo.member)
  assert.equal(second.id, first.id)
  assert.notEqual(other.id, first.id)
  assert.deepEqual(await load(first), empty)
  assert.deepEqual(await (await request('api/photos', 200, first, image)).json(), { id: photo })
  const save = { version: 0, kitchen }
  await request('api/kitchen', 200, first, save)
  const snapshot = { version: 1, kitchen }
  assert.deepEqual(await load(second), snapshot)
  assert.deepEqual(await (await request('api/kitchen', 409, second, save)).json(), snapshot)
  await request('api/kitchen?since=1', 204, second)
  assert.deepEqual(Buffer.from(await (await request('api/photos/' + photo, 200, second)).arrayBuffer()), image)
  await request('api/photos/' + photo, 404, other)
  await request('api/kitchen', 400, other, save)
  for (const stale of [{ cookie: other.cookie }, { cookie: other.cookie, id: first.id }]) {
    await request('api/kitchen', 401, stale)
    await request('api/kitchen', 401, stale, save)
    await request('api/photos/' + photo, 401, stale)
    await request('api/photos', 401, stale, image)
    await request('api/recipe', 401, stale, { mode: 'text', text: 'Rice' })
    await request('api/stats', 401, stale, pageEvent)
  }
  assert.deepEqual(await load(other), empty)
  await request('api/kitchen', 200, other, { version: 0, kitchen: { ...empty.kitchen, pantry: ['beans'] } })
  assert.deepEqual(await load(second), snapshot)
  const stats = await (await request('api/stats', 200, admin)).json()
  assert.deepEqual(stats.totals, {
    recipes: 1, photos: 1, generated: 0, translations: 0, toBuy: 1, checked: 0, favorites: 1, pantry: 2
  })
  assert.doesNotMatch(JSON.stringify(stats), /Private recipe|blueberries|flour|beans|lemon|household|alex/)
  assert.ok(!JSON.stringify(stats).includes(photo))
  const reset = { ...create, action: 'reset', password: 'testing-cookbook-2' }
  await members(admin, reset)
  await request('api/session', 401, first)
  await request('api/kitchen', 401, second)
  await login(create.username, create.password, 401)
  const replacement = await login(reset.username, reset.password)
  assert.equal(replacement.id, first.id)
  assert.deepEqual(await load(replacement), snapshot)
  assert.deepEqual(await members(admin, { action: 'remove', username: reset.username }), { members: [demo.username] })
  assert.equal((await (await request('api/stats', 200, admin)).json()).totals.recipes, 0)
  await request('api/kitchen', 401, replacement)
  await members(admin, create)
  const fresh = await login(create.username, create.password)
  assert.notEqual(fresh.id, first.id)
  assert.deepEqual(await load(fresh), empty)
  await request('api/photos/' + photo, 404, fresh)
  const { events } = await (await request('api/admin/logs', 200, admin)).json()
  for (const event of ['create', 'reset', 'remove']) {
    assert.ok(events.some(e => e.event === event && e.username === create.username))
  }
  assert.doesNotMatch(JSON.stringify(events), /blueberries|Private recipe|testing-cookbook/)
})

test('upgrade privately preserves the previous cookbook once, even after an interrupted copy', { skip: !available }, async t => {
  const { home, request, login, members, load } = await setup(t, { legacy: true })
  const old = { version: 2, kitchen }
  const previous = { version: 1, kitchen: empty.kitchen }
  const credential = readFileSync(join(home, 'access.json'), 'utf8')
  writeFileSync(join(home, 'members.json'), JSON.stringify({ alex: JSON.parse(credential) }))
  writeFileSync(join(home, 'kitchen.json'), JSON.stringify(old))
  writeFileSync(join(home, 'previous.json'), JSON.stringify(previous))
  const admin = await login('admin', demo.admin)
  // The missing photo must prevent publishing anyone's partial directory.
  await request('api/admin/accounts', 503, admin)
  assert.equal(existsSync(join(home, 'users')), false)
  writeFileSync(join(home, 'photos', photo), image)
  assert.deepEqual(await members(admin), { members: ['alex', 'household'] })
  const owner = await login('household', demo.member)
  const other = await login('alex', demo.member)
  assert.deepEqual(await load(owner), old)
  assert.deepEqual(await load(other), empty)
  await request('api/photos/' + photo, 200, owner)
  await request('api/photos/' + photo, 404, other)
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'users', owner.id, 'previous.json'))), previous)
  await request('api/kitchen', 200, owner, { ...empty, version: 2 })
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'kitchen.json'))), old)
  assert.equal(readFileSync(join(home, 'access.json'), 'utf8'), credential)
  for (const username of ['household', 'alex']) await members(admin, { action: 'remove', username })
  assert.deepEqual(await members(admin), { members: [] })
  await login('household', demo.member, 401)
  await login('alex', demo.member, 401)
  assert.deepEqual(await members(admin), { members: [] })
  const { events } = await (await request('api/admin/logs', 200, admin)).json()
  assert.equal(events.filter(e => e.event === 'migration').length, 1)
})
