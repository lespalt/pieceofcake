// Tests queued cover generation, cancellation and cleanup after failed or outdated saves.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCoverJobs } from '../frontend/cover-jobs.js'

const success = { ok: true, json: async () => ({ cover: 'inline-image' }) }
const recipe = id => ({
  id, name: 'Pie ' + id, ingredients: ['1 cup of milk'],
  steps: [{ text: 'Mix.', translations: { de: 'Mischen.' }, ingredientIndexes: [0] }],
  source: 'https://example.org/pie', swaps: { 0: 'oat milk' },
})

function setup(overrides = {}) {
  const first = recipe('a')
  const second = recipe('b')
  const recipes = new Map([[first.id, first], [second.id, second]])
  const requests = [], writes = [], removed = [], changes = []
  const jobs = createCoverJobs({
    lookup: id => recipes.get(id),
    save: (current, photo) => {
      recipes.set(current.id, { ...current, photo })
      return true
    },
    onChange: (id, status) => changes.push([id, status]),
    request: async (url, options) => {
      requests.push({ url, ...options })
      return success
    },
    importCover: async data => data === 'inline-image' ? 'decoded-file' : undefined,
    saveMedia: async (file, type) => {
      writes.push([file, type])
      return 'photo-' + writes.length
    },
    deleteMedia: async id => removed.push(id),
    ...overrides,
  })
  return { ...jobs, first, second, recipes, requests, writes, removed, changes }
}

test('only sends original recipe text and commits the latest metadata exactly once', async () => {
  const q = setup()
  const task = q.enqueue(q.first)
  q.enqueue(q.first)
  assert.equal(q.status('a'), 'pending')
  const updated = {
    ...q.first, translations: { fr: { name: 'Tarte' } },
    steps: [{ text: 'Mix.', translations: { fr: 'Mélanger.' } }], facts: { yield: '4' },
  }
  q.recipes.set('a', updated)
  await task
  q.enqueue(q.recipes.get('a'))
  assert.equal(q.requests.length, 1)
  const [request] = q.requests
  assert.equal(request.url, './api/recipe')
  assert.equal(request.method, 'POST')
  assert.equal(request.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(request.body), {
    mode: 'cover', name: 'Pie a', ingredients: ['1 cup of milk'], steps: ['Mix.'],
  })
  assert.deepEqual(q.writes, [['decoded-file', 'image']])
  assert.deepEqual(q.recipes.get('a'), { ...updated, photo: 'photo-1' })
  assert.deepEqual(q.removed, [])
  assert.deepEqual(q.changes, [['a', 'pending'], ['a', '']])
  assert.equal(q.status('a'), '')
})

test('runs serially through storage and skips a queued recipe removed before its turn', async () => {
  const writing = Promise.withResolvers()
  const stored = Promise.withResolvers()
  const q = setup({ saveMedia: () => { writing.resolve(); return stored.promise } })
  q.enqueue(q.first)
  const end = q.enqueue(q.second)
  await writing.promise
  assert.equal(q.status('b'), 'pending')
  assert.equal(q.requests.length, 1)
  q.recipes.delete('b')
  stored.resolve('new-photo')
  await end
  assert.equal(q.requests.length, 1)
  assert.equal(q.recipes.get('a').photo, 'new-photo')
  assert.equal(q.status('b'), '')
})

test('cancel aborts the active request, skips queued work and leaves a new job on the same ID intact', async () => {
  const started = Promise.withResolvers()
  const response = Promise.withResolvers()
  let attempts = 0
  const q = setup({ request: async (_, { signal }) => {
    if (++attempts > 1) return success
    started.resolve(signal)
    return response.promise
  } })
  q.enqueue(q.first)
  q.enqueue(q.second)
  const signal = await started.promise
  q.cancel('a')
  q.cancel('b')
  assert.equal(signal.aborted, true)
  const replacement = q.enqueue(q.first)
  response.resolve(success)
  await replacement
  assert.equal(attempts, 2)
  assert.deepEqual(q.writes, [['decoded-file', 'image']])
  assert.equal(q.recipes.get('a').photo, 'photo-1')
  assert.equal(q.recipes.get('b').photo, undefined)
  assert.deepEqual(q.changes, [
    ['a', 'pending'], ['b', 'pending'], ['a', ''], ['b', ''], ['a', 'pending'], ['a', ''],
  ])
})

test('stale or cancelled writes discard the stored blob without overwriting user changes', async () => {
  for (const change of [
    q => { q.first.name = 'New title' },
    q => { q.first.ingredients[0] = '2 cups milk' },
    q => { q.first.steps[0].text = 'Bake.' },
    q => { q.first.photo = 'user-photo' },
    q => q.recipes.delete('a'),
    q => q.cancel('a'),
  ]) {
    let saved = false
    const q = setup({
      saveMedia: async () => { change(q); return 'stale' },
      save: () => { saved = true; return true },
    })
    await q.enqueue(q.first)
    assert.equal(saved, false)
    assert.deepEqual(q.removed, ['stale'])
    assert.equal(q.status('a'), '')
  }
})

test('a rejected or throwing save is cleaned up and does not stop the next job', async () => {
  for (const reject of [() => false, () => { throw new Error('Storage full') }]) {
    const q = setup({ save: current => current.id === 'a' ? reject() : true })
    q.enqueue(q.first)
    await q.enqueue(q.second)
    assert.equal(q.status('a'), 'failed')
    assert.equal(q.status('b'), '')
    assert.deepEqual(q.removed, ['photo-1'])
    assert.equal(q.requests.length, 2)
  }
})

test('reports server, network, decoding and media errors without retrying', async () => {
  for (const [status, response] of [[429, 'limit'], [403, 'unavailable'], [503, 'unavailable'], [502, 'failed']]) {
    let calls = 0
    const q = setup({ request: async () => { calls++; return { ok: false, status } } })
    await q.enqueue(q.first)
    assert.equal(q.status('a'), response)
    assert.equal(calls, 1)
    assert.deepEqual(q.writes, [])
    q.cancel('a')
    assert.equal(q.status('a'), '')
  }
  const fail = async () => { throw new Error('offline') }
  for (const overrides of [{ request: fail }, { importCover: () => undefined }, { saveMedia: fail }]) {
    const q = setup(overrides)
    await q.enqueue(q.first)
    assert.equal(q.status('a'), 'failed')
    assert.equal(q.recipes.get('a').photo, undefined)
  }
})
