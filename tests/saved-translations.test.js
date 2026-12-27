// Checks when saved translations survive a reload or become invalid after an edit.
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { readKitchen } from '../frontend/model.js'
import { savedTranslation, translateRecipe, unchangedText } from '../frontend/translations.js'

// Keep even accidental calls to the default transport offline.
const network = mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected request') })
test.after(() => {
  mock.restoreAll()
  assert.equal(network.mock.callCount(), 0)
})

const original = {
  name: 'Crème — Vanille',
  ingredients: ['1½ cups Milch', '2 jaunes d’œuf'],
  steps: ['Warm the milk.\nDo not boil.', 'Eigelb einrühren.']
}
const french = {
  name: 'Crème à la vanille',
  ingredients: ['1½ tasse de lait', '2 jaunes d’œuf'],
  steps: ['Chauffer le lait sans le faire bouillir.', 'Incorporer les jaunes d’œuf.']
}
const german = {
  name: 'Vanillecreme',
  ingredients: ['1½ Tassen Milch', '2 Eigelb'],
  steps: ['Milch erwärmen, nicht kochen.', 'Eigelb einrühren.']
}

function recipe() {
  return {
    id: 'cream', name: original.name, ingredients: [...original.ingredients],
    steps: original.steps.map((text, i) => ({
      text, ingredientIndexes: [i], inputSteps: i ? [0] : [], translations: { en: 'Preview' }
    })),
    source: 'https://example.org/recipe', photo: 'local-id', swaps: { 0: 'Oat milk' }
  }
}

test('each target gets only the exact original text, and saved copies survive a kitchen reload', async () => {
  const source = recipe()
  const { signal } = new AbortController()
  const request = mock.fn(async (_, options) => Response.json(
    JSON.parse(options.body).language === 'fr' ? french : german
  ))
  const first = await translateRecipe(source, 'fr', signal, request)
  const both = await translateRecipe(first, 'de', signal, request)
  assert.deepEqual(source, recipe())
  assert.deepEqual(first.translations, { fr: french })
  assert.deepEqual(both, { ...source, translations: { fr: french, de: german } })
  assert.equal(request.mock.callCount(), 2)
  for (const [i, language] of ['fr', 'de'].entries()) {
    const [url, options] = request.mock.calls[i].arguments
    assert.equal(url, './api/recipe')
    assert.equal(options.method, 'POST')
    assert.equal(new Headers(options.headers).get('content-type'), 'application/json')
    assert.equal(options.signal, signal)
    assert.deepEqual(JSON.parse(options.body), { mode: 'translate', language, ...original })
  }
  const stored = JSON.stringify({ recipes: [both], language: 'fr' })
  const kitchen = readKitchen(JSON.parse(stored))
  const [restored] = kitchen.recipes
  assert.deepEqual(restored, both)
  assert.deepEqual(savedTranslation(restored, kitchen.language), french)
  const switched = readKitchen({ ...kitchen, language: 'de' })
  assert.deepEqual(savedTranslation(switched.recipes[0], switched.language), german)
  assert.equal(savedTranslation(restored, 'en'), undefined)
  for (const language of ['fr', 'de']) {
    assert.equal(await translateRecipe(restored, language, signal, request), restored)
  }
  assert.equal(request.mock.callCount(), 2)
})

test('empty sections are valid when the original has no rows in those sections', async () => {
  for (const section of ['ingredients', 'steps']) {
    const source = { ...recipe(), [section]: [] }
    const target = { ...french, [section]: [] }
    const translated = await translateRecipe(source, 'fr', undefined, async () => Response.json(target))
    assert.deepEqual(savedTranslation(translated, 'fr'), target)
  }
})

test('only edits to the exact title, ingredient lines or directions invalidate saved translations', () => {
  const before = recipe()
  const metadata = recipe()
  metadata.photo = 'other-id'
  metadata.swaps = {}
  metadata.translations = { fr: french }
  metadata.steps[1].inputSteps = []
  delete metadata.steps[0].translations
  assert.equal(unchangedText(before, metadata), true)
  assert.equal(unchangedText(null, before), false)
  assert.equal(unchangedText(before, undefined), false)
  for (const change of [
    copy => { copy.name += '!' },
    copy => { copy.ingredients[0] = '1 cup Milch' },
    copy => copy.ingredients.reverse(),
    copy => { copy.steps[0].text = original.steps[0].replace('\n', ' ') },
    copy => copy.steps.reverse(),
    copy => copy.steps.pop()
  ]) {
    const edited = recipe()
    change(edited)
    assert.equal(unchangedText(before, edited), false)
  }
})

test('partial, malformed and stale copies are neither served from storage nor accepted from the server', async () => {
  const source = { ...recipe(), translations: { de: german } }
  for (const copy of [
    null, {}, { ...french, name: '  ' }, { ...french, name: 7 },
    { ...french, ingredients: 'milk' }, { ...french, ingredients: ['lait'] },
    { ...french, ingredients: ['lait', null] }, { ...french, steps: undefined },
    { ...french, steps: [...french.steps, 'Serve'] }, { ...french, steps: ['Heat', '  '] },
    { ...french, steps: [{ text: 'Heat' }, 'Mix'] }
  ]) {
    assert.equal(savedTranslation({ ...source, translations: { fr: copy } }, 'fr'), undefined)
    await assert.rejects(translateRecipe(source, 'fr', undefined, async () => Response.json(copy)), /did not match/i)
  }
  assert.deepEqual(source.translations, { de: german })
  const stale = { ...source, translations: { de: german, fr: { ...french, steps: [] } } }
  const repaired = await translateRecipe(stale, 'fr', undefined, async () => Response.json(french))
  assert.deepEqual(repaired.translations, { de: german, fr: french })
})

test('server errors, connection failures and invalid JSON leave the source and other translations intact', async () => {
  const source = { ...recipe(), translations: { de: german } }
  for (const [status, code, message] of [
    [403, 'NO_KEY', /API key/i], [413, 'TOO_LARGE', /too long/i],
    [429, 'LIMIT', /limit/i], [502, 'TRANSLATION_MISMATCH', /did not match/i],
    [502, 'AI_UNAVAILABLE', /could not translate/i]
  ]) {
    const request = async () => Response.json({ code }, { status })
    await assert.rejects(translateRecipe(source, 'fr', undefined, request), message)
  }
  for (const request of [async () => { throw new Error('Offline') }, async () => new Response('not JSON')]) {
    await assert.rejects(translateRecipe(source, 'fr', undefined, request), /could not translate/i)
  }
  assert.deepEqual(source, { ...recipe(), translations: { de: german } })
})
