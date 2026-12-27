// Tests automatic recipe translations across edits, cancellations, retries and page reloads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTranslationJobs } from '../frontend/translations.js'

function recipe(id) {
  return {
    id, name: 'Flan', ingredients: ['2 eggs', '200 mL lait'], steps: [{ text: 'Mischen.', ingredientIndexes: [0, 1] }],
    swaps: { 0: 'Tofu' }, photo: 'initial', source: 'https://example.org/flan'
  }
}
const translations = {
  en: { name: 'Flan', ingredients: ['2 eggs', '200 mL milk'], steps: ['Mix.'] },
  fr: { name: 'Flan', ingredients: ['2 œufs', '200 mL de lait'], steps: ['Mélanger.'] },
  de: { name: 'Flan', ingredients: ['2 Eier', '200 mL Milch'], steps: ['Mischen.'] }
}
const busy = () => Response.json({ code: 'BUSY' }, { status: 429 })

function setup({ respond, recipes = new Map([['a', recipe('a')], ['b', recipe('b')]]), ...options } = {}) {
  const calls = [], writes = [], changes = [], delays = []
  const queue = createTranslationJobs({
    lookup: id => recipes.get(id),
    save(current, language, copy) {
      writes.push([current.id, language])
      recipes.set(current.id, { ...current, translations: { ...current.translations, [language]: copy } })
      return true
    },
    onChange: (...event) => changes.push(event),
    wait: async ms => { delays.push(ms) },
    request: async (url, { method, body, signal }) => {
      const payload = JSON.parse(body)
      calls.push({ url, method, payload })
      return respond ? respond(payload.language, signal) : Response.json(translations[payload.language])
    },
    ...options
  })
  return { ...queue, calls, writes, recipes, changes, delays }
}

test('one save starts all three translations, preferred language first, preserving concurrent metadata', async () => {
  const q = setup()
  const first = q.recipes.get('a')
  const task = q.enqueue(first, 'fr')
  assert.equal(q.enqueue(first), task)
  assert.equal(q.status('a'), 'pending')
  const latest = { ...first, photo: 'new', swaps: {}, facts: { yield: '4' } }
  q.recipes.set('a', latest)
  await task
  const languages = ['fr', 'en', 'de']
  assert.deepEqual(q.writes, languages.map(language => ['a', language]))
  assert.deepEqual(q.calls, languages.map(language => ({
    url: './api/recipe', method: 'POST',
    payload: { mode: 'translate', language, name: 'Flan', ingredients: first.ingredients, steps: ['Mischen.'] }
  })))
  assert.deepEqual(q.changes, [['a', 'pending', undefined], ...languages.map(lang => ['a', 'pending', lang]), ['a', '', undefined]])
  assert.deepEqual(q.recipes.get('a'), { ...latest, translations })
  assert.deepEqual(first, recipe('a'))
  await q.enqueue(q.recipes.get('a'))
  assert.equal(q.calls.length, 3)
})

test('a concurrent save wins and a queued recipe deleted before its turn is skipped', async () => {
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const q = setup({ respond: language => {
    if (language === 'en') { started.resolve(); return pending.promise }
    return Response.json(translations[language])
  } })
  q.enqueue(q.recipes.get('a'))
  const last = q.enqueue(q.recipes.get('b'))
  await started.promise
  const existing = { en: { ...translations.en, name: 'Egg custard' }, fr: translations.fr }
  q.recipes.set('a', { ...recipe('a'), translations: existing })
  q.recipes.delete('b')
  pending.resolve(Response.json(translations.en))
  await last
  assert.deepEqual(q.writes, [['a', 'de']])
  assert.deepEqual(q.recipes.get('a').translations, { ...existing, de: translations.de })
  assert.equal(q.status('b'), '')
  assert.equal(q.calls.length, 2)
})

test('edits cancel stale jobs and retranslate the new text without a stale write', async () => {
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const q = setup({ respond: (language, signal) => {
    if (q.calls.length > 1) return Response.json(translations[language])
    started.resolve(signal)
    return pending.promise
  } })
  q.enqueue(q.recipes.get('a'))
  const signal = await started.promise
  const changed = { ...recipe('a'), name: 'Custard' }
  q.recipes.set('a', changed)
  const last = q.enqueue(changed)
  assert.equal(signal.aborted, true)
  pending.resolve(Response.json(translations.en))
  await last
  assert.equal(q.calls.length, 4)
  assert.equal(q.writes.length, 3)
  assert.equal(q.recipes.get('a').name, changed.name)
  assert.deepEqual(q.recipes.get('a').translations, translations)
})

test('in-place edits or deletion while translating invalidate the result', async () => {
  for (const change of [q => q.recipes.get('a').steps[0].text = 'Cool.', q => q.recipes.delete('a'), q => q.cancel('a')]) {
    const q = setup({ respond: language => { change(q); return Response.json(translations[language]) } })
    await q.enqueue(q.recipes.get('a'))
    assert.equal(q.status('a'), '')
    assert.equal(q.calls.length, 1)
    assert.deepEqual(q.writes, [])
  }
})

test('a rejected measurement is never saved or retried and does not lose the other translations', async () => {
  const q = setup({ respond: language => Response.json(language === 'fr'
    ? { ...translations.fr, ingredients: ['3 œufs', '200 mL de lait'] } : translations[language]) })
  await q.enqueue(q.recipes.get('a'))
  assert.equal(q.calls.length, 3)
  assert.equal(q.status('a'), 'failed')
  assert.deepEqual(q.recipes.get('a'), { ...recipe('a'), translations: { en: translations.en, de: translations.de } })
})

test('busy requests use bounded backoff and resume the same target', async () => {
  const q = setup({ respond: language => q.calls.length < 3 ? busy() : Response.json(translations[language]) })
  await q.enqueue(q.recipes.get('a'))
  assert.deepEqual(q.delays, [1000, 2000])
  assert.deepEqual(q.calls.map(({ payload }) => payload.language), ['en', 'en', 'en', 'fr', 'de'])
  assert.deepEqual(q.recipes.get('a').translations, translations)
  const blocked = setup({ respond: busy })
  await blocked.enqueue(blocked.recipes.get('a'))
  assert.equal(blocked.status('a'), 'limit')
  assert.equal(blocked.calls.length, 7)
})

test('provider, quota, offline and storage failures do not retry potentially charged requests', async () => {
  for (const [status, options] of [
    ['unavailable', { respond: () => Response.json({}, { status: 403 }) }],
    ['limit', { respond: () => Response.json({}, { status: 429 }) }],
    ['failed', { respond: () => Response.json({}, { status: 502 }) }],
    ['failed', { respond: () => { throw Error('Offline') } }],
    ['failed', { save: () => false }],
    ['failed', { save: () => { throw Error('Storage full') } }]
  ]) {
    const q = setup(options)
    await q.enqueue(q.recipes.get('a'))
    assert.equal(q.status('a'), status)
    assert.equal(q.calls.length, 1)
    assert.deepEqual(q.recipes.get('a'), recipe('a'))
  }
})

test('reload resumes only unstarted targets in that tab and ignores unrelated or changed recipes', async () => {
  let marker
  const storage = {
    setItem(_, value) { marker = value },
    getItem() { return marker },
    removeItem() { marker = null }
  }
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const q = setup({ storage, respond: language => {
    if (language === 'fr') { started.resolve(); return pending.promise }
    return Response.json(translations[language])
  } })
  q.enqueue(q.recipes.get('a'))
  const last = q.enqueue(q.recipes.get('b'))
  await started.promise
  assert.equal(marker.includes('Flan'), false)
  const recipes = structuredClone(q.recipes)
  recipes.set('b', { ...recipe('b'), name: 'Changed' })
  recipes.set('c', recipe('c'))
  const reloaded = setup({ storage, recipes })
  await reloaded.resume()
  assert.deepEqual(reloaded.writes, [['a', 'de']])
  assert.equal(reloaded.calls.length, 1)
  assert.equal(reloaded.status('a'), 'failed', 'the interrupted language is still unavailable')
  assert.equal(marker, null)
  q.clear()
  pending.resolve(Response.json(translations.fr))
  await last
  assert.equal(marker, null)
  assert.deepEqual(q.writes, [['a', 'en']])
})

test('a busy but unbilled target resumes after reload only if the recipe is unchanged', async () => {
  let marker
  const storage = {
    setItem(_, value) { marker = value },
    getItem() { return marker },
    removeItem() { marker = null }
  }
  const waiting = Promise.withResolvers()
  const next = Promise.withResolvers()
  const q = setup({ storage, respond: busy, wait() { waiting.resolve(); return next.promise } })
  const task = q.enqueue(q.recipes.get('a'), 'de')
  await waiting.promise
  const prior = marker
  const changed = setup({ storage })
  changed.recipes.get('a').ingredients[1] = '250 mL de lait'
  await changed.resume()
  assert.deepEqual(changed.calls, [])
  assert.equal(marker, null)
  marker = prior
  const fresh = setup({ storage })
  await fresh.resume()
  assert.deepEqual(fresh.writes, [['a', 'de'], ['a', 'en'], ['a', 'fr']])
  assert.equal(marker, null)
  q.clear()
  next.resolve()
  await task
  assert.equal(q.calls.length, 1)
})

test('disabled session storage and an unavailable view do not block saving translations', async () => {
  const unavailable = () => { throw Error('Unavailable') }
  const q = setup({ storage: { setItem: unavailable, getItem: unavailable, removeItem: unavailable }, onChange: unavailable })
  await q.resume()
  await q.enqueue(q.recipes.get('a'))
  assert.equal(q.status('a'), '')
  assert.deepEqual(q.recipes.get('a').translations, translations)
})
