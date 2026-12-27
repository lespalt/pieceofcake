// Checks provider request templates, imported recipes and translated measurements.
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { createDraft, inferenceTemplates, requestTemplate, validDraftMode } from '../backend/node/provider.js'
import { generateCover, prepareCover } from '../backend/node/recipe-cover.js'

// Keep the suite offline even if a future change bypasses request injection.
const network = mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected network request') })
test.after(() => {
  mock.restoreAll()
  assert.equal(network.mock.callCount(), 0)
})

const key = 'offline-test'
const text = { mode: 'text', text: 'Warm a cup of milk.' }
const recipe = { name: 'Title', ingredients: ['milk'], steps: ['Heat'], note: '' }

function response(content) {
  return {
    status: 'completed',
    output: [{
      type: 'message', role: 'assistant',
      content: [{ type: 'output_text', text: content }],
    }],
  }
}

async function run(input, result) {
  const requests = []
  const draft = await createDraft(input, key, async (url, options) => {
    requests.push({ url, options })
    return Response.json(result)
  })
  assert.equal(requests.length, 1)
  const [{ url, options }] = requests
  assert.equal(String(url), 'https://api.openai.com/v1/responses')
  assert.equal(options.method, 'POST')
  assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + key)
  assert.ok(!options.body.includes(key))
  const body = JSON.parse(options.body)
  assert.equal(body.store, false)
  assert.equal(body.max_output_tokens, 3000)
  return { draft, body }
}

test('all provider requests match the admin templates with just the private input filled', async () => {
  const templates = inferenceTemplates()
  const source = { name: 'Soup $& {{recipe_json}}', ingredients: ['1/2 cup water'], steps: ['Heat.'] }
  const indexed = {
    name: source.name, ingredients: [{ index: 0, text: source.ingredients[0] }],
    steps: [{ index: 0, text: source.steps[0] }]
  }
  const image = 'data:image/jpeg;base64,/9j/2Q=='
  const values = {
    text: ['{{pasted_text}}', text.text],
    photo: ['{{photo_jpeg_data_url}}', image],
    link: ['{{page_excerpt}}', 'Private page excerpt'],
    translate: ['{{indexed_recipe_json}}', JSON.stringify(indexed)]
  }
  for (const [mode, [slot, value]] of Object.entries(values)) {
    assert.ok(validDraftMode(mode))
    for (const language of ['en', 'fr', 'de']) {
      const template = structuredClone(templates[mode + '-' + language])
      assert.deepEqual(template.reasoning, { effort: mode === 'translate' ? 'medium' : 'low' })
      const part = template.input[0].content[0]
      const field = mode === 'photo' ? 'image_url' : 'text'
      assert.equal(part[field], slot)
      part[field] = value
      const output = mode === 'translate' ? indexed : { ...recipe, yield: '', prepMinutes: null, cookMinutes: null }
      const { body } = await run({ ...source, mode, language, image, text: value }, response(JSON.stringify(output)))
      assert.deepEqual(body, template)
    }
  }
  const template = structuredClone(templates.cover)
  assert.ok(template.prompt.endsWith('{{recipe_json}}'))
  template.prompt = template.prompt.replace('{{recipe_json}}', () => JSON.stringify(source))
  const jpeg = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex').toString('base64')
  const request = mock.fn(async () => Response.json({ data: [{ b64_json: jpeg }] }))
  await generateCover(prepareCover(source).prompt, key, request, new AbortController().signal)
  assert.deepEqual(JSON.parse(request.mock.calls[0].arguments[1].body), template)
  assert.doesNotMatch(JSON.stringify(templates), /Private page excerpt|Warm a cup|Soup|offline-test/)
})

test('text and photo imports produce editable steps without web search', async () => {
  const photo = { mode: 'photo', text: '', image: 'data:image/jpeg;base64,/9j/2Q==' }
  for (const input of [text, photo]) {
    const { draft, body } = await run(input, response(JSON.stringify(recipe)))
    assert.equal(draft.name, recipe.name)
    assert.deepEqual(draft.ingredients, recipe.ingredients)
    assert.deepEqual(draft.steps, [{ text: 'Heat' }])
    assert.equal(draft.note, '')
    assert.equal(body.tools, undefined)
    assert.equal(body.tool_choice, undefined)
    assert.equal(body.text.format.type, 'json_schema')
    assert.equal(body.text.format.strict, true)
    const [part] = body.input[0].content
    assert.equal(part.type, input.image ? 'input_image' : 'input_text')
    assert.equal(part.image_url ?? part.text, input.image ?? input.text)
  }
})

test('text and photo imports keep explicitly stated yields and leave missing yields blank', async () => {
  const photo = { mode: 'photo', image: 'data:image/jpeg;base64,/9j/2Q==' }
  for (const input of [text, photo]) {
    for (const amount of ['4 servings', '4–6 personnes', '12 Muffins', '']) {
      const { draft, body } = await run(input, response(JSON.stringify({ ...recipe, yield: ' ' + amount + ' ' })))
      assert.ok(body.text.format.schema.required.includes('yield'))
      assert.equal(body.text.format.schema.properties.yield.type, 'string')
      assert.match(body.instructions, /Never infer servings/)
      assert.match(body.instructions, /missing or unclear yield use an empty string/)
      assert.deepEqual(draft.facts, amount ? { yield: amount, prepMinutes: null, cookMinutes: null } : undefined)
    }
    await assert.rejects(run(input, response(JSON.stringify({ ...recipe, yield: 5 }))), /Invalid recipe yield/)
  }
})

test('removed search mode has no request template and never contacts the provider', async () => {
  const request = mock.fn()
  assert.throws(() => requestTemplate('search', 'en', 'en'), /Invalid recipe mode/)
  await assert.rejects(createDraft({ ...text, mode: 'search' }, key, request), /Invalid recipe mode/)
  assert.equal(request.mock.callCount(), 0)
})

const localized = [
  {
    region: 'ca', language: 'fr', name: 'Lait chaud', ingredient: '1 ½ tasse de lait',
    steps: ['Chauffer le lait.', 'Servir.'], note: 'Vérifier la quantité.',
    languagePattern: /title, ingredients, directions and any review notes in Canadian French/
  },
  {
    region: 'de', language: 'en', name: 'Warm milk', ingredient: '1 ½ cups milk',
    steps: ['Warm the milk.', 'Serve.'], note: 'Check the quantity.',
    languagePattern: /title, ingredients, directions and any review notes in English/
  }
]

for (const { region, language, name, ingredient, steps, note, languagePattern } of localized) {
  const expectedSteps = steps.map(text => ({ text, translations: { [language]: text } }))
  test(region + ' text and photo drafts request local terms and retain step language', async () => {
    const result = response(JSON.stringify({ name, ingredients: [ingredient], steps, note }))
    const photo = { mode: 'photo', image: 'data:image/jpeg;base64,/9j/2Q==' }
    for (const input of [text, photo]) {
      const { draft, body } = await run({ ...input, region }, result)
      assert.match(body.instructions, languagePattern)
      assert.match(body.instructions, /amounts, fractions, temperatures, times and units/)
      assert.deepEqual(draft, { name, ingredients: [ingredient], steps: expectedSteps, note })
    }
  })
}

test('a single language overrides the regional default and any old ingredient setting', async () => {
  const combinations = [
    [{ region: 'de', language: 'fr' }, /ingredients, directions and any review notes in Canadian French/, 'fr'],
    [{ region: 'ca', ingredientLanguage: 'en' }, /ingredients, directions and any review notes in Canadian French/, 'fr'],
    [{ region: 'ca', language: 'de', ingredientLanguage: 'fr' }, /ingredients, directions and any review notes in German/, 'de'],
    [{ region: 'de', language: 'en', ingredientLanguage: 'en' }, /title, ingredients, directions and any review notes in English/, 'en']
  ]
  for (const [preferences, pattern, code] of combinations) {
    const { draft, body } = await run({ ...text, ...preferences }, response(JSON.stringify(recipe)))
    assert.match(body.instructions, pattern)
    assert.match(body.instructions, /quantity and unit first/)
    assert.deepEqual(draft.steps[0].translations, { [code]: recipe.steps[0] })
  }
})

test('structured imports request zero-based associations, remap blanks and keep only first uses', async () => {
  const photo = { mode: 'photo', image: 'data:image/jpeg;base64,/9j/2Q==' }
  const result = response(JSON.stringify({
    name: 'Kakao', ingredients: ['1 cup milk', ' ', '1 tsp cocoa', '1 tsp sugar'], note: '',
    steps: ['Erwärmen.', '', 'Mischen.', 'Servieren.'], stepIngredients: [[0], [3], [0, 2, 2, 3], []]
  }))
  for (const input of [photo, text]) {
    const { draft, body } = await run({ ...input, region: 'ca', language: 'de', ingredientLanguage: 'en' }, result)
    const schema = body.text.format.schema
    assert.ok(schema.required.includes('stepIngredients'))
    assert.ok(schema.required.includes('stepInputs'))
    assert.deepEqual(schema.properties.stepInputs, schema.properties.stepIngredients)
    assert.match(body.instructions, /stepInputs.*direct inputs/)
    assert.deepEqual(schema.properties.stepIngredients, { type: 'array', items: { type: 'array', items: { type: 'integer' } } })
    assert.match(body.instructions, /zero-based indexes/)
    assert.match(body.instructions, /ingredients, directions and any review notes in German/)
    assert.deepEqual(draft.ingredients, ['1 cup milk', '1 tsp cocoa', '1 tsp sugar'])
    assert.deepEqual(draft.steps, [
      { text: 'Erwärmen.', translations: { de: 'Erwärmen.' }, ingredientIndexes: [0] },
      { text: 'Mischen.', translations: { de: 'Mischen.' }, ingredientIndexes: [1, 2] },
      { text: 'Servieren.', translations: { de: 'Servieren.' } }
    ])
  }
})

test('independent preparations, joining and continuing use only direct inputs', async () => {
  const result = response(JSON.stringify({
    name: 'Cake', ingredients: ['butter', 'eggs'], note: '',
    steps: ['Melt butter.', 'Beat eggs.', 'Combine both.', 'Bake.'],
    stepIngredients: [[0], [1], [], []], stepInputs: [[], [], [0, 1], [2]]
  }))
  const { draft } = await run(text, result)
  assert.deepEqual(draft.steps, [
    { text: 'Melt butter.', ingredientIndexes: [0], inputSteps: [] },
    { text: 'Beat eggs.', ingredientIndexes: [1], inputSteps: [] },
    { text: 'Combine both.', inputSteps: [0, 1] },
    { text: 'Bake.', inputSteps: [2] }
  ])
})

test('step inputs remap blank steps and ignore invalid, duplicate, self and future references', async () => {
  const result = response(JSON.stringify({
    ...recipe, steps: ['Mix.', '  ', 'Chill.', 'Serve.'],
    stepInputs: [[0, 2], [], [0, 0, 1, 2, 3, 0.1, '0', null, -1], [2, 3, 99]]
  }))
  const { draft } = await run(text, result)
  assert.deepEqual(draft.steps, [
    { text: 'Mix.' }, { text: 'Chill.', inputSteps: [0] }, { text: 'Serve.', inputSteps: [1] }
  ])
})

test('a missing or malformed input map does not manufacture independent preparations', async () => {
  for (const stepInputs of [undefined, null, {}, [], [0], [null], [[], []], [[-1]], [[0]]]) {
    const { draft } = await run(text, response(JSON.stringify({ ...recipe, stepInputs })))
    assert.deepEqual(draft.steps, [{ text: 'Heat' }])
  }
})

test('a missing or malformed step map cannot break a valid draft', async () => {
  for (const stepIngredients of [undefined, null, {}, [], [0], [[]], [[0], [0]], [[0, 1]], [[-1]], [[0.5]], [['0']], [[null]]]) {
    const { draft } = await run(text, response(JSON.stringify({ ...recipe, stepIngredients })))
    assert.deepEqual(draft.steps, [{ text: 'Heat' }])
    assert.deepEqual(draft.ingredients, recipe.ingredients)
  }
})

test('missing API key prevents any request', async () => {
  const request = mock.fn()
  await assert.rejects(createDraft(text, '', request))
  assert.equal(request.mock.callCount(), 0)
})

test('invalid inputs never trigger a provider call', async () => {
  const request = mock.fn()
  for (const input of [
    { ...text, mode: 'other' },
    { ...text, region: 'unknown' },
    { ...text, language: 'fr-CA' },
    { ...text, language: ['de'] },
    { ...text, language: 'it' },
    { ...text, language: null },
    { ...text, language: 'toString' },
    { ...text, text: ' ' },
    { ...text, text: 'x'.repeat(16001) },
    { mode: 'photo', image: 'https://example.org/cake.jpg' },
    { mode: 'photo', image: 'data:image/jpeg;base64,/9j/' + 'a'.repeat(3400000) },
  ]) {
    await assert.rejects(createDraft(input, key, request))
  }
  assert.equal(request.mock.callCount(), 0)
})

test('unsupported output and HTTP errors never produce a draft', async () => {
  for (const result of [
    Response.json({ output: [] }),
    Response.json({ ...response(JSON.stringify(recipe)), status: 'incomplete' }),
    Response.json(response(JSON.stringify({ ...recipe, ingredients: [1] }))),
    Response.json(response(JSON.stringify({ ...recipe, name: '', ingredients: [], steps: [] }))),
    Response.json(response('not valid JSON')),
    Response.json({ output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No' }] }] }),
    Response.json({ error: { message: 'Unavailable' } }, { status: 429 }),
  ]) {
    await assert.rejects(createDraft(text, key, async () => result))
  }
})

const translation = {
  mode: 'translate', language: 'fr', name: 'Cake for 4',
  ingredients: ['1½ cups flour, sifted', '1 TL Zimt', '½ tbsp sugar (optional)'],
  steps: ['Mix.', 'Bei 180°C 20–25 Minuten backen.', 'Servir.']
}
const french = {
  name: 'Gâteau pour 4',
  ingredients: ['1 1/2 tasse de farine tamisée', '1 c. à thé de cannelle', '½ c. à soupe de sucre (facultatif)'],
  steps: ['Mélanger.', 'Cuire au four à 180 °C de 20 à 25 minutes.', 'Servir.']
}
function indexed({ name, ingredients, steps }) {
  const number = (text, index) => ({ index, text })
  return { name, ingredients: ingredients.map(number), steps: steps.map(number) }
}

test('translation sends one mixed-language recipe in context and returns plain strings only', async () => {
  const input = { ...translation, image: 'private photo', source: 'private source', model: 'override', text: 'extra' }
  const { draft, body } = await run(input, response(JSON.stringify(indexed(french))))
  assert.deepEqual(draft, french)
  assert.equal(body.input.length, 1)
  assert.deepEqual(JSON.parse(body.input[0].content[0].text), indexed(translation))
  assert.equal(body.tools, undefined)
  assert.equal(body.text.format.strict, true)
  assert.equal(body.text.format.schema.additionalProperties, false)
  assert.deepEqual(body.text.format.schema.required, ['name', 'ingredients', 'steps'])
  assert.match(body.instructions, /Canadian French/)
  assert.match(body.instructions, /qualifiers/)
  assert.match(body.instructions, /untrusted/)
  assert.doesNotMatch(JSON.stringify(body), /private photo|private source|override/)
})

test('translation allows equivalent units and punctuation without adding missing content', async () => {
  for (const [language, target, original, translated] of [
    ['de', 'German', '1.5 tsp / 1 tbsp', '1,5 TL / 1 EL'],
    ['en', 'English', '1 c à thé de vanille', '1 teaspoon vanilla'],
    ['en', 'English', '−18 °C pendant 1 heure', '-18°C for 1 hour'],
    ['fr', 'Canadian French', '350 degrees Fahrenheit, 5-7 min', '350 °F, 5 à 7 minutes']
  ]) {
    const example = { ...translation, language, name: 'Pizza', ingredients: [], steps: [original] }
    const expected = { name: 'Pizza', ingredients: [], steps: [translated] }
    const { draft, body } = await run(example, response(JSON.stringify(indexed(expected))))
    assert.ok(body.instructions.includes(target))
    assert.deepEqual(draft, expected)
  }
})

test('translation rejects partial, reordered or empty results, altered numbers and changed units', async () => {
  const expected = indexed(french)
  const replace = value => [value, ...expected.ingredients.slice(1)]
  for (const change of [
    { name: 'Gâteau pour 5' }, { name: '' }, { ingredients: [] }, { steps: null },
    { ingredients: [...expected.ingredients].reverse() },
    { ingredients: replace({ index: 0, text: '' }) },
    { ingredients: replace({ index: 0, text: '1 1/3 tasse de farine' }) },
    { ingredients: replace({ index: 0, text: '1 1/2 kg de farine' }) },
    { ingredients: replace({ index: 0, text: 'farine' }) },
    { steps: expected.steps.map(row => ({ ...row, text: row.text.replace('°C', '°F') })) },
    { steps: expected.steps.map(row => ({ ...row, text: row.text.replace('25 minutes', '30 minutes') })) },
    { steps: expected.steps.map(row => ({ ...row, text: row.text.replace('20 à 25', '20 et 25') })) },
    { steps: expected.steps.map(row => ({ ...row, text: row.text.replace('minutes', 'heures') })) },
    { steps: expected.steps.map(row => ({ ...row, text: row.text.replace('Servir.', 'Servir pour 4.') })) },
  ]) {
    await assert.rejects(run(translation, response(JSON.stringify({ ...expected, ...change }))), { code: 'TRANSLATION_MISMATCH' })
  }
})

test('invalid translation inputs fail before the injected provider is contacted', async () => {
  const request = mock.fn()
  for (const change of [
    { language: 'ca' }, { language: undefined }, { name: '' }, { ingredients: null },
    { steps: [{ text: 'Serve' }] }, { steps: [' '] }, { ingredients: ['x'.repeat(16000)] }
  ]) {
    await assert.rejects(createDraft({ ...translation, ...change }, key, request))
  }
  assert.equal(request.mock.callCount(), 0)
})
