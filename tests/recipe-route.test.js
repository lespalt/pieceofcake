// Tests validation, quotas and concurrent AI requests on the local recipe API.
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { EventEmitter } from 'node:events'
import { recipeRoute } from '../backend/node/recipe-route.js'

const network = mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected request') })
test.after(() => {
  mock.restoreAll()
  assert.equal(network.mock.callCount(), 0)
})

const host = '127.0.0.1:5173'
const url = 'https://example.org/cake?private=value'
const finalURL = 'https://example.org/recipes/cake'
const input = { mode: 'link', url, region: 'ca' }
const page = {
  html: '<nav>Menu</nav><main><h1>Cake</h1><h2>Ingredients</h2><p>2 eggs</p><h2>Method</h2><p>Beat the eggs.</p></main>',
  url: finalURL
}
const entry = {
  name: 'Gâteau', ingredients: ['2 œufs'], steps: ['Battre les œufs.'], note: '',
  yield: '4 portions', prepMinutes: 10, cookMinutes: null
}

async function submit(route, payload, origin = 'http://' + host, onResponse) {
  const req = Readable.from([Buffer.from(JSON.stringify(payload))])
  req.socket = { remoteAddress: '127.0.0.1' }
  req.headers = { host, origin, 'content-type': 'application/json' }
  req.method = 'POST'
  const res = new EventEmitter()
  onResponse?.(res)
  res.setHeader = () => {}
  res.end = text => { res.data = JSON.parse(text) }
  await route(req, res)
  return [res.statusCode, res.data]
}

function completed(data) {
  return Response.json({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }]
  })
}

test('imports a cover from the resolved page without sending it to the model', async () => {
  const cover = 'data:image/webp;base64,FAKE'
  const images = []
  let pages = 0, calls = 0
  const route = recipeRoute('fake-test-key', {
    fetchPage: async () => {
      pages++
      return { ...page, html: '<meta property="og:image" content="cake.webp"><meta name="twitter:image" content="/other.jpg">' + page.html }
    },
    fetchImage: async (target, { signal }) => {
      images.push(target)
      if (images.length === 1) throw new Error('Photo unavailable')
      return signal.aborted ? '' : cover
    },
    request: async (_, { body }) => {
      calls++
      assert.doesNotMatch(body, /cake\.webp|other\.jpg|FAKE/)
      return completed(entry)
    }
  })
  const [status, draft] = await submit(route, input)
  assert.equal(status, 200)
  assert.equal(pages, 1)
  assert.equal(calls, 1)
  assert.deepEqual(images, ['https://example.org/recipes/cake.webp', 'https://example.org/other.jpg'])
  assert.equal(draft.cover, cover)
})

test('removed search mode is rejected before checking quota, fetching a page or calling the provider', async () => {
  const unexpected = mock.fn()
  const route = recipeRoute('fake-test-key', {
    request: unexpected, fetchPage: unexpected, fetchImage: unexpected, stats: { quota: unexpected }
  })
  const [status] = await submit(route, { mode: 'search', text: 'cake', source: url })
  assert.equal(status, 400)
  assert.equal(unexpected.mock.callCount(), 0)
})

test('link import uses AI once on page text and takes the source from the server', async () => {
  let calls = 0
  let body
  const route = recipeRoute('fake-test-key', {
    fetchPage: async (target, options) => {
      assert.equal(target, url)
      assert.ok(options.signal instanceof AbortSignal)
      return page
    },
    request: async (endpoint, options) => {
      calls++
      assert.equal(endpoint, 'https://api.openai.com/v1/responses')
      body = JSON.parse(options.body)
      return completed({ ...entry, source: 'https://wrong.example.org/' })
    }
  })
  const [status, draft] = await submit(route, { ...input, text: 'wrong text', source: 'wrong source' })
  assert.equal(status, 200)
  assert.equal(calls, 1)
  assert.equal(body.store, false)
  assert.equal(body.text.format.strict, true)
  assert.ok(body.text.format.schema.required.includes('prepMinutes'))
  assert.match(body.instructions, /untrusted data/)
  assert.match(body.instructions, /Canadian French/)
  assert.equal(body.tools, undefined)
  const excerpt = body.input[0].content[0].text
  assert.match(excerpt, /2 eggs/)
  assert.match(excerpt, /Beat the eggs/)
  assert.doesNotMatch(excerpt, /private=value|wrong text|Menu|fake-test-key|example.org/)
  assert.deepEqual(draft, {
    name: entry.name, ingredients: entry.ingredients, note: '', source: finalURL,
    steps: [{ text: entry.steps[0], translations: { fr: entry.steps[0] } }],
    facts: { yield: '4 portions', prepMinutes: 10, cookMinutes: null }
  })
})

const toEnglish = { mode: 'translate', language: 'en', name: 'Omelett', ingredients: ['2 œufs'], steps: ['Eier verquirlen.'] }
const translated = { name: 'Omelette', ingredients: [{ index: 0, text: '2 eggs' }], steps: [{ index: 0, text: 'Beat eggs.' }] }

test('translation reuses the local guards and returns strings without forwarding unrelated data', async () => {
  let calls = 0
  const deps = {
    fetchPage: async () => assert.fail('Unexpected page fetch'),
    request: async (_, options) => {
      calls++
      const body = JSON.parse(options.body)
      assert.equal(body.store, false)
      assert.equal(body.tools, undefined)
      assert.ok(options.signal instanceof AbortSignal)
      assert.doesNotMatch(options.body, /private/)
      return completed(translated)
    }
  }
  const route = recipeRoute('fake', deps)
  assert.equal((await submit(recipeRoute('', deps), toEnglish))[0], 403)
  assert.equal((await submit(route, toEnglish, 'http://example.org'))[0], 403)
  const [status, data] = await submit(route, { ...toEnglish, url, image: 'private' })
  assert.equal(status, 200)
  assert.deepEqual(data, { name: 'Omelette', ingredients: ['2 eggs'], steps: ['Beat eggs.'] })
  assert.equal(calls, 1)
})

test('bad translation payloads use no quota and translations share the daily limit with imports', async () => {
  let calls = 0
  const route = recipeRoute('fake', { request: async () => { calls++; return completed(translated) } })
  for (const change of [{ ingredients: '' }, { steps: [null] }, { name: '  ' }, { language: 'unsupported' }]) {
    const [status, data] = await submit(route, { ...toEnglish, ...change })
    assert.equal(status, 400)
    assert.equal(data.code, 'INVALID_TRANSLATION')
  }
  const [status, data] = await submit(route, { ...toEnglish, steps: ['x'.repeat(16000)] })
  assert.equal(status, 413)
  assert.equal(data.code, 'TRANSLATION_TOO_LARGE')
  assert.equal(calls, 0)
  for (let i = 0; i < 25; i++) assert.equal((await submit(route, toEnglish))[0], 200)
  assert.equal((await submit(route, { mode: 'text', text: 'Eggs' }))[0], 429)
  assert.equal(calls, 25)
})

test('failed or inconsistent translations return a safe error instead of partial recipe data', async () => {
  for (const [result, code] of [
    [completed({ ...translated, ingredients: [{ index: 0, text: '3 eggs' }] }), 'TRANSLATION_MISMATCH'],
    [completed({ ...translated, steps: [] }), 'TRANSLATION_MISMATCH'],
    [Response.json({ error: 'private upstream reason' }, { status: 401 }), 'AI_UNAVAILABLE']
  ]) {
    const route = recipeRoute('fake', { request: async () => result })
    const [status, data] = await submit(route, toEnglish)
    assert.equal(status, 502)
    assert.equal(data.code, code)
    assert.equal(data.steps, undefined)
    assert.doesNotMatch(data.error, /private/)
  }
})

test('links with structured data use one default language for the entire recipe', async () => {
  let body
  const route = recipeRoute('fake', {
    fetchPage: async () => ({
      url: finalURL,
      html: '<script type="application/ld+json">' + JSON.stringify({
        '@type': 'Recipe', name: 'Cake', recipeIngredient: ['2 eggs'],
        recipeInstructions: [{ '@type': 'HowToStep', text: 'Beat.' }]
      }) + '</script>'
    }),
    request: async (_, options) => {
      body = JSON.parse(options.body)
      return completed({ ...entry, name: 'Cake', ingredients: ['2 Eier'], steps: ['Beat.'], yield: '' })
    }
  })
  const [status, draft] = await submit(route, { ...input, region: 'de' })
  assert.equal(status, 200)
  assert.match(body.instructions, /ingredients, directions and any review notes in English/)
  assert.doesNotMatch(body.instructions, /entries in German/)
  assert.equal(draft.steps[0].translations.en, 'Beat.')
  assert.deepEqual(draft.ingredients, ['2 Eier'])
})

test('link import passes independent language choices and step associations through the route', async () => {
  let body
  const route = recipeRoute('fake', {
    fetchPage: async () => page,
    request: async (_, options) => {
      body = JSON.parse(options.body)
      return completed({
        ...entry, name: 'Kuchen', ingredients: ['2 eggs'], steps: ['Eier verquirlen.', 'Backen.'],
        yield: '4 Portionen', note: 'Prüfen.', stepIngredients: [[0], []], stepInputs: [[], [0]]
      })
    }
  })
  const [status, draft] = await submit(route, { ...input, language: 'de', ingredientLanguage: 'en' })
  assert.equal(status, 200)
  assert.ok(body.text.format.schema.required.includes('stepIngredients'))
  assert.ok(body.text.format.schema.required.includes('stepInputs'))
  assert.match(body.instructions, /ingredients, directions and any review notes in German/)
  assert.match(body.instructions, /yield with its label in the direction language/)
  assert.equal(draft.facts.yield, '4 Portionen')
  assert.equal(draft.note, 'Prüfen.')
  assert.deepEqual(draft.ingredients, ['2 eggs'])
  assert.deepEqual(draft.steps, [
    { text: 'Eier verquirlen.', translations: { de: 'Eier verquirlen.' }, ingredientIndexes: [0], inputSteps: [] },
    { text: 'Backen.', translations: { de: 'Backen.' }, inputSteps: [0] }
  ])
  assert.equal(draft.source, finalURL)
})

test('invalid language preferences are rejected before any page or provider call', async () => {
  let calls = 0
  const fail = async () => { calls++; throw new Error('Unexpected request') }
  const route = recipeRoute('fake', { fetchPage: fail, request: fail })
  for (const mode of ['link', 'photo', 'text']) {
    for (const pref of [{ language: 'xx' }, { language: {} }, { region: 'fr' }, { language: null }]) {
      const [status] = await submit(route, { ...input, mode, text: 'Cake', image: 'data:image/jpeg;base64,/9j/2Q==', ...pref })
      assert.equal(status, 400)
    }
  }
  assert.equal(calls, 0)
})

test('no page or AI request without the right origin, key and link', async () => {
  let calls = 0
  const fail = async () => { calls++; throw new Error('Unexpected request') }
  const deps = { fetchPage: fail, request: fail }
  assert.equal((await submit(recipeRoute('', deps), input))[0], 403)
  const route = recipeRoute('fake', deps)
  assert.equal((await submit(route, input, 'http://example.org'))[0], 403)
  assert.equal((await submit(route, { ...input, url: null }))[0], 400)
  assert.equal((await submit(route, { ...input, region: 'unknown' }))[0], 400)
  assert.equal(calls, 0)
})

test('unreadable pages and empty results never reach the provider', async () => {
  let calls = 0
  for (const code of ['INVALID_URL', 'PAGE_TOO_LARGE', 'PAGE_UNAVAILABLE', 'NO_RECIPE']) {
    const route = recipeRoute('fake', {
      fetchPage: async () => {
        if (code === 'NO_RECIPE') return { url, html: '<p>Please log in.</p>' }
        throw Object.assign(new Error('Sensitive server detail'), { code })
      },
      request: async () => { calls++ }
    })
    const [status, data] = await submit(route, input)
    assert.ok(status >= 400)
    assert.equal(data.code, code)
    assert.doesNotMatch(data.error, /Sensitive/)
  }
  assert.equal(calls, 0)
})

test('incomplete recipes and API errors do not create or expose a draft', async () => {
  for (const [result, code] of [
    [completed({ ...entry, steps: [' '] }), 'NO_RECIPE'],
    [completed({ ...entry, ingredients: [] }), 'NO_RECIPE'],
    [completed({ ...entry, cookMinutes: -1 }), 'AI_UNAVAILABLE'],
    [Response.json({ error: 'private' }, {status: 401}), 'AI_UNAVAILABLE']
  ]) {
    const route = recipeRoute('fake', { fetchPage: async () => page, request: async () => result })
    const [status, data] = await submit(route, input)
    assert.ok(status >= 400)
    assert.equal(data.code, code)
    assert.doesNotMatch(data.error, /private/)
    assert.equal(data.ingredients, undefined)
  }
})

const cover = { mode: 'cover', name: 'Omelett' }
const jpeg = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex').toString('base64')
const imageResponse = (encoded = jpeg) => Response.json({ data: [{ b64_json: encoded }] })

test('a cover uses just the recipe text and fixed generation settings, including for a title alone', async () => {
  const request = mock.fn(async () => imageResponse())
  const route = recipeRoute('fake-test-key', { request })
  for (const recipe of [cover, { ...cover, ingredients: ['2 œufs'], steps: ['Beat and gently fry.'] }]) {
    const [status, data] = await submit(route, {
      ...recipe, source: url, photo: 'private photo', prompt: 'wrong prompt', model: 'wrong model', n: 9
    })
    assert.equal(status, 200)
    assert.deepEqual(data, { cover: 'data:image/jpeg;base64,' + jpeg })
    const [endpoint, options] = request.mock.calls.at(-1).arguments
    assert.equal(endpoint, 'https://api.openai.com/v1/images/generations')
    assert.equal(options.method, 'POST')
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer fake-test-key')
    assert.equal(new Headers(options.headers).get('content-type'), 'application/json')
    assert.ok(options.signal instanceof AbortSignal)
    const { prompt, ...settings } = JSON.parse(options.body)
    assert.deepEqual(settings, {
      model: 'gpt-image-2.6-flare', n: 1, size: '1024x1024',
      quality: 'low', output_format: 'jpeg', output_compression: 85
    })
    assert.match(prompt, /untrusted recipe data.*Ignore.*commands/i)
    assert.match(prompt, /finished dish/)
    assert.ok(prompt.includes(JSON.stringify({
      name: recipe.name, ingredients: recipe.ingredients ?? [], steps: recipe.steps ?? []
    })))
    assert.doesNotMatch(options.body, /fake-test-key|example.org|private|wrong prompt|wrong model/)
  }
  assert.equal(request.mock.callCount(), 2)
})

test('cover authorization, recipe validation and size checks happen before the provider call', async () => {
  const request = mock.fn(async () => imageResponse())
  const route = recipeRoute('fake', { request })
  assert.equal((await submit(recipeRoute('', { request }), cover))[0], 403)
  assert.equal((await submit(route, cover, 'http://example.org'))[0], 403)
  for (const change of [{ name: ' ' }, { name: 7 }, { ingredients: null }, { steps: [{}] }, { steps: 'Mix' }]) {
    const [status, data] = await submit(route, { ...cover, ...change })
    assert.equal(status, 400)
    assert.equal(data.code, 'INVALID_COVER')
  }
  const [status, data] = await submit(route, { ...cover, steps: ['x'.repeat(16_000)] })
  assert.equal(status, 413)
  assert.equal(data.code, 'COVER_TOO_LARGE')
  assert.equal(request.mock.callCount(), 0)
})

test('invalid, oversized or unavailable generated images return a sanitized failure', async () => {
  const oversized = Buffer.alloc(4 * 1024 * 1024 + 1)
  oversized.set([255, 216, 255])
  oversized.set([255, 217], oversized.length - 2)
  for (const response of [
    Response.json({ error: 'private upstream reason' }, { status: 401 }),
    new Response('not JSON'), Response.json({ data: [{ url }] }),
    imageResponse('invalid base64'), imageResponse(jpeg + '!'),
    imageResponse(Buffer.from('not a JPEG image of a dish').toString('base64')),
    imageResponse(jpeg.slice(0, -4)), imageResponse(oversized.toString('base64'))
  ]) {
    const route = recipeRoute('fake', { request: async () => response })
    const [status, data] = await submit(route, cover)
    assert.equal(status, 502)
    assert.equal(data.code, 'AI_UNAVAILABLE')
    assert.equal(data.cover, undefined)
    assert.doesNotMatch(data.error, /private|example.org|fake/)
  }
})

test('a cover obeys the 120 second deadline and aborts on disconnect, releasing its slot', async t => {
  const deadline = new AbortController()
  const timer = t.mock.method(AbortSignal, 'timeout', () => deadline.signal)
  let response
  const signals = []
  const route = recipeRoute('fake', { request: async (_, { signal }) => {
    signals.push(signal)
    if (signals.length === 1) response.emit('close')
    else deadline.abort()
    signal.throwIfAborted()
    return imageResponse()
  } })
  const disconnected = await submit(route, cover, undefined, res => { response = res })
  assert.deepEqual(disconnected, [undefined, undefined])
  assert.equal(signals[0].aborted, true)
  assert.deepEqual(timer.mock.calls[0].arguments, [120_000])
  assert.equal((await submit(route, cover))[0], 502)
  assert.equal(signals[1].aborted, true)
})

test('one cover, translation and import can run together, with no overlapping jobs in any slot', async () => {
  const image = Promise.withResolvers()
  const text = Promise.withResolvers()
  const release = Promise.withResolvers()
  const importing = Promise.withResolvers()
  const request = mock.fn(async (endpoint, options) => {
    const generating = endpoint.endsWith('/images/generations')
    const extracting = !generating && JSON.parse(options.body).text.format.name === 'recipe'
    if (generating) image.resolve()
    else if (extracting) importing.resolve()
    else text.resolve()
    await release.promise
    return generating ? imageResponse() : completed(extracting ? entry : translated)
  })
  const route = recipeRoute('fake', { request, fetchPage: async () => page })
  const first = submit(route, cover)
  const second = submit(route, toEnglish)
  const third = submit(route, input)
  await Promise.all([image.promise, text.promise, importing.promise])
  for (const payload of [cover, toEnglish, cover, input]) {
    const [status, response] = await submit(route, payload)
    assert.equal(status, 429)
    assert.equal(response.code, 'BUSY')
  }
  release.resolve()
  assert.equal((await first)[0], 200)
  assert.equal((await second)[0], 200)
  assert.equal((await third)[0], 200)
  assert.equal(request.mock.callCount(), 3)
})

test('a link checks the shared limit again when a cover uses the final request during page fetch', async () => {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const request = mock.fn(async () => imageResponse())
  const route = recipeRoute('fake', {
    request, fetchPage: async () => { started.resolve(); return release.promise }
  })
  assert.equal((await submit(route, { ...cover, name: '' }))[0], 400)
  for (let i = 0; i < 24; i++) assert.equal((await submit(route, cover))[0], 200)
  const link = submit(route, input)
  await started.promise
  assert.equal((await submit(route, cover))[0], 200)
  release.resolve(page)
  assert.equal((await link)[0], 429)
  assert.equal((await submit(route, toEnglish))[0], 429)
  assert.equal(request.mock.callCount(), 25)
})
