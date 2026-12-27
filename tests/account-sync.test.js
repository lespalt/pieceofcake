// Tests cookbook synchronization, concurrent edits and recovery across devices on one account.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { mergeKitchen, accountSync, hosted } from '../frontend/account-sync.js'
import { translateRecipe } from '../frontend/translations.js'

const empty = () => ({ recipes: [], groceries: [], favorites: [], pantry: [] })
const item = name => ({ name, sources: [], manual: true, checked: false })
const milk = item('milk')
const tart = { name: 'Apple tart', id: '1-2-3', ingredients: ['1 apple'], steps: [], swaps: {} }

test('a checkout on one device and a different purchase or preference on another both survive', () => {
  assert.equal(hosted, false)
  const before = { ...empty(), groceries: [milk], favorites: ['jam'] }
  const ours = { ...before, groceries: [{ ...milk, checked: true }], favorites: [] }
  const other = { ...before, groceries: [{ ...milk, store: 'REWE' }, item('lemons')], pantry: ['flour'] }
  assert.deepEqual(mergeKitchen(before, ours, other), {
    copies: false, kitchen: { ...empty(), groceries: [{ ...milk, checked: true, store: 'REWE' }, item('lemons')], pantry: ['flour'] }
  })
})

test('same recipe edits preserve both copies, independent metadata combines and stale tabs cannot undo deletion', () => {
  const before = { ...empty(), recipes: [tart] }
  const left = { ...before, recipes: [{ ...tart, name: 'Pie' }] }
  const right = { ...before, recipes: [{ ...tart, name: 'Pudding' }] }
  const both = mergeKitchen(before, left, right)
  assert.equal(both.copies, true)
  assert.deepEqual(both.kitchen.recipes.map(r => r.name), ['Pudding', 'Pie (2)'])
  assert.notEqual(both.kitchen.recipes[0].id, both.kitchen.recipes[1].id)
  const photo = { ...before, recipes: [{ ...tart, photo: 'a' }] }
  const source = { ...before, recipes: [{ ...tart, source: 'https://example.org/' }] }
  assert.equal(mergeKitchen(before, photo, source).kitchen.recipes[0].photo, 'a')
  assert.equal(mergeKitchen(before, photo, source).kitchen.recipes[0].source, 'https://example.org/')
  const reordered = { ...before, recipes: [{ id: tart.id, swaps: {}, ...tart }], pantry: ['beans'] }
  assert.deepEqual(mergeKitchen(before, reordered, empty()).kitchen, { ...empty(), pantry: ['beans'] })
})

function harness() {
  let remote = { kitchen: empty(), version: 0 }
  let pending = null
  let offline = false
  let hold, holdRead, failure, busy = false
  const reads = []
  const changes = []
  const states = []
  function client() {
    return accountSync({
      storage: {
        getItem: () => pending,
        setItem: (_, value) => { pending = value },
        removeItem: () => { pending = null }
      },
      status: s => states.push(s), apply: value => changes.push(value), busy: () => busy,
      async request(path, options) {
        if (offline) throw Error()
        if (failure) return new Response(null, { status: failure })
        if (!options.method) {
          reads.push(path)
          const response = path.endsWith('since=' + remote.version)
            ? new Response(null, { status: 204 }) : Response.json(remote)
          const blocked = holdRead
          holdRead = null
          if (blocked) await blocked
          return response
        }
        const { version, kitchen } = JSON.parse(options.body)
        if (hold) await hold
        if (version !== remote.version) return Response.json(remote, { status: 409 })
        remote = { version: version + 1, kitchen }
        return Response.json({ version: remote.version })
      }
    })
  }
  return {
    client, states, changes, reads, remote: () => remote, pending: () => pending,
    offline(value) { offline = value },
    failure(status) { failure = status },
    busy(value) { busy = value },
    holdRead() {
      const { promise, resolve } = Promise.withResolvers()
      holdRead = promise
      return resolve
    },
    elsewhere(changes) { remote = { version: remote.version + 1, kitchen: { ...remote.kitchen, ...changes } } },
    hold() { return new Promise(resolve => { hold = new Promise(unblock => resolve(unblock)) }) }
  }
}

test('pulling during a poll performs one fresh read after the older snapshot and coalesces pulls', async () => {
  const h = harness(), sync = h.client()
  await sync.start()
  const releasePoll = h.holdRead()
  const poll = sync.sync()
  h.elsewhere({ groceries: [milk] })
  const releasePull = h.holdRead()
  const first = sync.refresh()
  assert.equal(sync.refresh(), first)
  assert.equal(h.reads.length, 2)
  releasePoll()
  await poll
  assert.equal(h.reads.length, 3)
  assert.deepEqual(h.changes, [])
  assert.equal(sync.refresh(), first)
  releasePull()
  assert.equal(await first, 'updated')
  assert.deepEqual(h.changes, [h.remote().kitchen])
  assert.equal(await sync.refresh(), 'current')
  assert.equal(h.reads.at(-1), './api/kitchen?since=1')
  assert.equal(h.changes.length, 1)
})

test('pulling during a pending save waits for its merge and reads the acknowledged version', async () => {
  const h = harness(), sync = h.client()
  const data = await sync.start()
  const release = await h.hold()
  sync.save({ ...data, pantry: ['rice'] })
  h.elsewhere({ recipes: [tart] })
  const pull = sync.refresh()
  assert.equal(h.reads.length, 1)
  release()
  assert.equal(await pull, 'updated')
  assert.equal(h.reads.at(-1), './api/kitchen?since=2')
  assert.deepEqual(h.remote().kitchen, { ...empty(), pantry: ['rice'], recipes: [tart] })
  assert.equal(sync.pending(), false)
  assert.equal(h.pending(), null)
})

test('a pull respects editors opened before or during a request', async () => {
  const h = harness(), sync = h.client()
  assert.equal(await sync.refresh(), 'deferred')
  await sync.start()
  h.elsewhere({ groceries: [milk] })
  h.busy(true)
  assert.equal(await sync.refresh(), 'deferred')
  assert.equal(h.reads.length, 1)
  h.busy(false)
  const release = h.holdRead()
  const pull = sync.refresh()
  h.busy(true)
  release()
  assert.equal(await pull, 'deferred')
  assert.deepEqual(h.changes, [])
  h.busy(false)
  assert.equal(await sync.refresh(), 'updated')
  assert.deepEqual(h.changes, [h.remote().kitchen])
})

test('a manual check reports sync failures and retains pending local changes until recovery', async () => {
  const h = harness(), sync = h.client()
  const data = await sync.start()
  h.offline(true)
  sync.save({ ...data, pantry: ['rice'] })
  assert.equal(await sync.refresh(), 'offline')
  h.offline(false)
  for (const [status, message] of [[401, 'login'], [413, 'full'], [503, 'offline']]) {
    h.failure(status)
    assert.equal(await sync.refresh(), message)
    assert.equal(h.states.at(-1), message)
    assert.equal(sync.pending(), true)
    assert.ok(h.pending())
  }
  h.failure(null)
  h.elsewhere({ groceries: [milk] })
  assert.equal(await sync.refresh(), 'updated')
  assert.deepEqual(h.remote().kitchen, { ...empty(), groceries: [milk], pantry: ['rice'] })
  assert.equal(h.states.at(-1), '')
  assert.equal(h.pending(), null)
})

test('sync retries a stale edit against the new revision and keeps display preferences local', async () => {
  const h = harness(), sync = h.client()
  const data = await sync.start()
  h.elsewhere({ recipes: [tart] })
  sync.save({ ...data, groceries: [milk], language: 'fr', dark: true })
  await setImmediate()
  assert.deepEqual(h.remote(), { version: 2, kitchen: { ...empty(), groceries: [milk], recipes: [tart] } })
  assert.deepEqual(h.changes, [h.remote().kitchen])
  assert.equal(h.pending(), null)
  assert.equal(sync.pending(), false)
})

test('a second edit while a save is in flight is transmitted without another user action', async () => {
  const h = harness(), sync = h.client()
  const data = await sync.start()
  const release = await h.hold()
  sync.save({ ...data, recipes: [tart] })
  sync.save({ ...data, recipes: [tart], pantry: ['cream'] })
  assert.equal(sync.pending(), true)
  release()
  await setImmediate()
  assert.deepEqual(h.remote(), { version: 2, kitchen: { ...empty(), recipes: [tart], pantry: ['cream'] } })
  assert.equal(sync.pending(), false)
})

test('outage keeps edits for same-tab recovery and merges subsequent changes', async () => {
  const h = harness(), sync = h.client()
  const data = await sync.start()
  h.offline(true)
  sync.save({ ...data, pantry: ['beans'] })
  await setImmediate()
  assert.equal(h.states.at(-1), 'offline')
  assert(h.pending())
  h.offline(false)
  h.elsewhere({ groceries: [milk] })
  const reloaded = h.client()
  assert.deepEqual(await reloaded.start(), { ...empty(), groceries: [milk], pantry: ['beans'] })
  await reloaded.sync()
  assert.deepEqual(h.remote().kitchen, { ...empty(), groceries: [milk], pantry: ['beans'] })
  assert.equal(h.pending(), null)
})

test('client refuses a hosted translation with different quantities or units', async () => {
  for (const ingredient of ['2 pommes', '1 kg de pommes']) {
    await assert.rejects(translateRecipe(tart, 'fr', undefined, async () =>
      Response.json({ name: 'Tarte', ingredients: [ingredient], steps: [] })), /did not match/i)
  }
})
