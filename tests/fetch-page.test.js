// Tests destination checks, redirects, download limits and cancellation for recipe pages and images.
import test from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib'
import { fetchRecipeImage, fetchRecipePage } from '../backend/node/fetch-page.js'

const link = 'https://example.org/recipe'
const publicIP = '93.184.216.34'
const page = '<h1>Crème brûlée</h1>'
function reply(body = page, headers = {}, statusCode = 200) {
  const stream = Readable.from([Buffer.from(body)])
  stream.statusCode = statusCode
  stream.headers = { 'content-type': 'text/html', ...headers }
  return stream
}
const redirect = location => reply('', { location, 'set-cookie': 'test=1' }, 302)

// Stub both transports and name resolution. No test needs network access.
function offline(t, responses = [], lookup = async () => [{ address: publicIP, family: 4 }]) {
  const calls = []
  const resolve = t.mock.method(dns, 'lookup', lookup)
  for (const client of [http, https]) {
    t.mock.method(client, 'get', (options, callback) => {
      calls.push({ client, options })
      const request = new EventEmitter()
      const result = responses.shift()
      queueMicrotask(() => result ? callback(result) : request.emit('error', new Error('Connection failed')))
      return request
    })
  }
  return { calls, resolve }
}

test('validates and pins the destination on every hop without copying cookies or fragments', async t => {
  const { calls, resolve } = offline(t, [
    redirect('/new'), redirect('https://www.example.org:443/dish?id=1#recipe'), reply(),
  ])
  const result = await fetchRecipePage('http://example.org:80/start')
  assert.deepEqual(result, { html: page, url: 'https://www.example.org/dish?id=1' })
  assert.equal(resolve.mock.callCount(), 3)
  assert.deepEqual(calls.map(call => call.options.path), ['/start', '/new', '/dish?id=1'])
  assert.equal(calls[0].client, http)
  assert.equal(calls[2].client, https)
  const { options } = calls[2]
  assert.equal(options.hostname, publicIP)
  assert.equal(options.servername, 'www.example.org')
  assert.equal(options.headers.Host, 'www.example.org')
  assert.equal(options.agent, false)
  assert.equal(options.rejectUnauthorized, true)
  assert.ok(!Object.keys(options.headers).some(key => /cookie|authorization|referer/i.test(key)))
})

test('rejects unsupported URLs, credentials, nonstandard ports and special addresses before connecting', async t => {
  const { calls, resolve } = offline(t)
  for (const url of [
    '', null, 'recipe', 'ftp://example.org', 'https:example.org', 'https://user:pass@example.org',
    'https://example.org:80', 'http://example.org:8080', 'http://localhost.', 'http://kitchen.local',
    'http://127.0.0.1', 'http://0x7f000001', 'http://169.254.169.254', 'http://10.1.1.1',
    'http://192.168.10.1', 'http://100.64.1.1', 'http://203.0.113.1', 'http://[::1]',
    'http://[::ffff:127.0.0.1]', 'http://[2001:db8::1]', 'http://[fc00::1]', 'http://[::2]',
  ]) await assert.rejects(fetchRecipePage(url), { code: 'INVALID_URL' })
  assert.equal(calls.length, 0)
  assert.equal(resolve.mock.callCount(), 0)
})

test('blocks a redirect if the original name starts returning mixed public and private answers', async t => {
  const answers = [[{ address: publicIP }], [{ address: publicIP }, { address: '::1' }]]
  const { calls } = offline(t, [redirect('/another')], async () => answers.shift())
  await assert.rejects(fetchRecipePage(link), { code: 'INVALID_URL' })
  assert.equal(calls.length, 1)
})

test('a public IPv6 literal connects without DNS and retains the bracketed Host header', async t => {
  const { calls, resolve } = offline(t, [reply()])
  await fetchRecipePage('https://[2606:4700:4700::1111]/dish')
  assert.equal(calls[0].options.hostname, '2606:4700:4700::1111')
  assert.equal(calls[0].options.headers.Host, '[2606:4700:4700::1111]')
  assert.equal(resolve.mock.callCount(), 0)
})

test('validates redirect URLs and stops after four redirects', async t => {
  const { calls } = offline(t, [redirect('//10.0.0.1/'), ...Array.from({ length: 5 }, () => redirect('/loop'))])
  await assert.rejects(fetchRecipePage(link), { code: 'INVALID_URL' })
  await assert.rejects(fetchRecipePage(link), { code: 'PAGE_UNAVAILABLE' })
  assert.equal(calls.length, 6)
})

test('decodes supported compressed pages and a declared legacy charset', async t => {
  const packed = [['gzip', gzipSync], ['deflate', deflateSync], ['br', brotliCompressSync]]
  offline(t, [
    ...packed.map(([encoding, pack]) => reply(pack(page), { 'content-encoding': encoding })),
    reply(Buffer.from(page, 'latin1'), { 'content-type': 'application/xhtml+xml; charset="iso-8859-1"' }),
  ])
  for (let i = 0; i < 4; i++) assert.equal((await fetchRecipePage(link)).html, page)
})

test('caps wire size, actual bytes and expanded HTML independently', async t => {
  const large = Buffer.alloc(4 * 1024 * 1024 + 1)
  offline(t, [
    reply('', { 'content-length': String(large.length) }),
    reply(large),
    reply(gzipSync(large), { 'content-encoding': 'gzip' }),
    reply(large, { 'content-encoding': 'gzip' }),
  ])
  for (let i = 0; i < 4; i++) await assert.rejects(fetchRecipePage(link), { code: 'PAGE_TOO_LARGE' })
})

test('normalizes HTTP, non-HTML, decompression, transport and DNS errors', async t => {
  const { resolve } = offline(t, [
    reply('', {}, 403), reply('', { 'content-type': 'application/json' }),
    reply('', { 'content-encoding': 'unknown' }), reply('broken', { 'content-encoding': 'gzip' }),
  ])
  resolve.mock.mockImplementationOnce(async () => { throw new Error('Cannot resolve') }, 5)
  for (let i = 0; i < 6; i++) await assert.rejects(fetchRecipePage(link), { code: 'PAGE_UNAVAILABLE' })
})

test('both caller cancellation and deadline stop the import while DNS is pending', async t => {
  const { calls } = offline(t, [], () => new Promise(() => {}))
  const caller = new AbortController()
  const deadline = new AbortController()
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal)
  const first = fetchRecipePage(link, { signal: caller.signal })
  caller.abort()
  await assert.rejects(first, { code: 'PAGE_UNAVAILABLE' })
  const second = fetchRecipePage(link)
  deadline.abort()
  await assert.rejects(second, { code: 'PAGE_UNAVAILABLE' })
  assert.equal(calls.length, 0)
})

test('cancellation interrupts a stalled response and closes the stream', async t => {
  const caller = new AbortController()
  const stalled = new Readable({ read() { caller.abort() } })
  stalled.statusCode = 200
  stalled.headers = { 'content-type': 'text/html' }
  offline(t, [stalled])
  await assert.rejects(fetchRecipePage(link, { signal: caller.signal }), { code: 'PAGE_UNAVAILABLE' })
  assert.equal(stalled.destroyed, true)
})

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const pngHeaders = { 'content-type': 'image/png' }

test('recipe images use the same public address checks and only return raster data URLs', async t => {
  const { calls } = offline(t, [
    redirect('https://cdn.example.org/dish.png?v=2#original'),
    reply(gzipSync(png), { ...pngHeaders, 'content-encoding': 'gzip' }),
    redirect('http://127.0.0.1/logo.png'),
  ])
  assert.equal(await fetchRecipeImage(link), 'data:image/png;base64,' + png.toString('base64'))
  assert.equal(calls[1].options.hostname, publicIP)
  assert.equal(calls[1].options.servername, 'cdn.example.org')
  assert.equal(calls[1].options.path, '/dish.png?v=2')
  assert.match(calls[1].options.headers.Accept, /image\/png/)
  assert.doesNotMatch(calls[1].options.headers.Accept, /svg|html/)
  await assert.rejects(fetchRecipeImage(link), { code: 'INVALID_URL' })
  await assert.rejects(fetchRecipeImage('file:///image.png'), { code: 'INVALID_URL' })
  assert.equal(calls.length, 3)
})

test('image content type and bytes must agree, with no active documents accepted', async t => {
  offline(t, [
    reply(), reply('<svg></svg>', { 'content-type': 'image/svg+xml' }),
    reply('<svg onload="bad"></svg>', pngHeaders),
    reply(png, { 'content-type': 'image/jpeg' }),
    reply(png.subarray(0, 8), pngHeaders), reply(png, pngHeaders, 403),
  ])
  for (let i = 0; i < 6; i++) await assert.rejects(fetchRecipeImage(link), { code: 'PAGE_UNAVAILABLE' })
})

test('photo limits apply to announced and decompressed sizes and cancellation', async t => {
  const large = Buffer.alloc(4 * 1024 * 1024 + 1)
  const { calls } = offline(t, [
    reply('', { ...pngHeaders, 'content-length': String(large.length) }),
    reply(gzipSync(large), { ...pngHeaders, 'content-encoding': 'gzip' }),
  ])
  const timer = t.mock.method(AbortSignal, 'timeout')
  await assert.rejects(fetchRecipeImage(link), { code: 'PAGE_TOO_LARGE' })
  await assert.rejects(fetchRecipeImage(link), { code: 'PAGE_TOO_LARGE' })
  await assert.rejects(fetchRecipeImage(link, { signal: AbortSignal.abort() }), { code: 'PAGE_UNAVAILABLE' })
  assert.ok(timer.mock.calls[0].arguments[0] <= 5000)
  assert.equal(calls.length, 2)
})
