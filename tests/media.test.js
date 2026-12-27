// Tests recipe source validation, image decoding and recovery from unusable covers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { deleteMedia, importCover, loadMedia, saveMedia } from '../frontend/media.js'
import { recipeSource } from '../frontend/recipe-editor.js'

test('recipe source may be omitted and preserves query strings and page anchors', () => {
  const link = 'https://example.org/cake?servings=4#recipe'
  assert.equal(recipeSource('  ' + link + '  '), link)
  assert.equal(recipeSource('http://example.org'), 'http://example.org/')
  for (const blank of [' ', '', null, undefined]) assert.equal(recipeSource(blank), '')
})

test('rejects invalid URLs, credentials and unsupported protocols', () => {
  for (const url of [1, 'not a URL', '/recipe', '//example.org', 'https://', 'https:example.org',
    'https://bad host/', 'https://user:pass@example.org', 'file:///cake.html', 'data:text/plain,test', 'javascript:void(0)']) {
    assert.equal(recipeSource(url), null)
  }
})

test('rejects missing and empty images before opening browser media APIs', async () => {
  const photo = new File(['sample'], 'photo.jpg', { type: 'image/jpeg' })
  await assert.rejects(saveMedia(null, 'image'), /non-empty/)
  await assert.rejects(saveMedia(new File([], 'empty.jpg', { type: 'image/jpeg' }), 'image'), /non-empty/)
  await assert.rejects(saveMedia(photo, 'other'), TypeError)
})

test('rejects non-photo uploads even when a file has a photo extension', async () => {
  await assert.rejects(saveMedia(new File(['x'], 'image.svg', { type: 'image/svg+xml' }), 'image'), /photo file/)
  await assert.rejects(saveMedia(new File(['x'], 'not-media.txt'), 'image'), /photo file/)
  await assert.rejects(saveMedia(new File(['x'], 'fake.jpg', { type: 'text/plain' }), 'image'), /photo file/)
})

test('empty optional IDs need no storage access', async () => {
  assert.equal(await loadMedia(null), undefined)
  await deleteMedia('')
})

// Model browser load and decode independently, without a network or image codec.
function mockImage(t) {
  const original = globalThis.Image
  const state = { width: 1200, height: 800, loaded: [], decoded: 0 }
  globalThis.Image = class {
    set src(url) {
      state.loaded.push(url)
      this.naturalWidth = state.width
      this.naturalHeight = state.height
      if (state.failure === 'load') return this.onerror()
      if (state.failure !== 'timeout') this.onload()
    }
    async decode() {
      state.decoded++
      if (state.failure === 'decode') throw new Error('Unsupported codec')
    }
    removeAttribute() {}
  }
  t.after(() => {
    if (original) globalThis.Image = original
    else delete globalThis.Image
  })
  return state
}

test('imported raster covers become local files only after successful browser decoding', async t => {
  const state = mockImage(t)
  const revoke = t.mock.method(URL, 'revokeObjectURL')
  const bytes = Buffer.from([0, 127, 128, 255])
  for (const format of ['jpeg', 'png', 'webp', 'gif', 'avif']) {
    const type = 'image/' + format
    const file = await importCover('data:' + type + ';base64,' + bytes.toString('base64'))
    assert.ok(file instanceof File)
    assert.equal(file.type, type)
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes)
  }
  assert.equal(state.decoded, 5)
  assert.ok(state.loaded.every(url => url.startsWith('blob:')))
  assert.deepEqual(revoke.mock.calls.map(call => call.arguments[0]), state.loaded)
})

test('invalid, oversized, remote and non-raster covers never reach the image loader', async t => {
  const state = mockImage(t)
  for (const value of [
    null, undefined, {}, '', 'https://example.org/photo.jpg', 'blob:abc',
    'data:image/svg+xml;base64,PHN2Zy8+', 'data:text/html;base64,AAAA',
    'data:image/png,abcd', 'data:image/jpeg;base64,', 'data:image/gif;base64,****',
    'data:image/png;base64,' + Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64')
  ]) assert.equal(await importCover(value), undefined)
  assert.deepEqual(state.loaded, [])
})

test('cover errors, timeouts and unsuitable image dimensions fall back to a text-only draft', async t => {
  const state = mockImage(t)
  const revoke = t.mock.method(URL, 'revokeObjectURL')
  const data = 'data:image/jpeg;base64,AAAA'
  for (const [width, height] of [[0, 0], [1, 1], [100, 100], [2000, 200], [8193, 2500], [6000, 5000]]) {
    Object.assign(state, { width, height })
    assert.equal(await importCover(data), undefined)
  }
  assert.equal(state.decoded, 0)
  Object.assign(state, { width: 600, height: 900 })
  for (const failure of ['load', 'decode', 'timeout']) {
    if (failure === 'timeout') t.mock.method(globalThis, 'setTimeout', callback => queueMicrotask(callback))
    state.failure = failure
    assert.equal(await importCover(data), undefined)
  }
  assert.equal(state.decoded, 1)
  assert.deepEqual(revoke.mock.calls.map(call => call.arguments[0]), state.loaded)
})
