// Downloads public recipe pages and cover images for local imports with address, size and time limits.
import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import { pipeline } from 'node:stream/promises'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import ipaddr from 'ipaddr.js'

const maxBytes = 4 * 1024 * 1024
const redirects = new Set([301, 302, 303, 307, 308])
const decoders = new Map([['gzip', createGunzip], ['deflate', createInflate], ['br', createBrotliDecompress]])
const htmlTypes = ['text/html', 'application/xhtml+xml']
const imageTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']

class PageError extends Error {
  constructor(code = 'PAGE_UNAVAILABLE') {
    super(code)
    this.code = code
  }
}

function pageURL(value, base) {
  if (typeof value !== 'string' || value.length > 8192 || /[\x00-\x1f\\]/.test(value) ||
      (!base && !/^https?:\/\/[^/]/i.test(value))) throw new PageError('INVALID_URL')
  const url = URL.parse(value, base)
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) {
    throw new PageError('INVALID_URL')
  }
  url.hash = ''
  return url
}

function isPublic(address) {
  if (!isIP(address) || address.includes('%')) return false
  const ip = ipaddr.parse(address)
  if (ip.range() !== 'unicast') return false
  // Limit IPv6 to global unicast space and exclude the Azure platform virtual IP.
  return ip.kind() === 'ipv6' ? ip.match(ipaddr.parse('2000::'), 3) : address !== '168.63.129.16'
}

async function publicAddress(host, signal) {
  if (isIP(host)) {
    if (!isPublic(host)) throw new PageError('INVALID_URL')
    return host
  }
  if (!/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/i.test(host) ||
      /\.(?:localhost|local|localdomain|internal|lan|home|arpa|invalid|onion|test)$/i.test(host)) {
    throw new PageError('INVALID_URL')
  }
  // DNS lookup itself cannot be cancelled. Stop waiting on it at the request deadline.
  const records = await new Promise((resolve, reject) => {
    const abort = () => reject(new PageError())
    signal.addEventListener('abort', abort, { once: true })
    dns.lookup(host, { all: true, order: 'ipv4first' }).then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort))
  })
  if (!records.length) throw new PageError()
  if (records.some(record => !isPublic(record.address))) throw new PageError('INVALID_URL')
  return records[0].address
}

async function getPage(url, signal, types) {
  signal.throwIfAborted()
  const host = url.hostname.replace(/^\[|\]$|\.$/g, '')
  const address = await publicAddress(host, signal)
  signal.throwIfAborted()
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    // Connect to the checked address, keeping the hostname for virtual hosting and TLS.
    client.get({
      hostname: address, path: url.pathname + url.search,
      servername: isIP(host) ? undefined : host, rejectUnauthorized: true,
      agent: false, signal,
      headers: {
        Host: url.host, Accept: types.join(', '),
        'Accept-Encoding': 'gzip, deflate, br', 'User-Agent': 'PieceOfCake/1.0'
      }
    }, resolve).once('error', reject)
  })
}

async function* bounded(stream) {
  let bytes = 0
  for await (const chunk of stream) {
    bytes += chunk.length
    if (bytes > maxBytes) throw new PageError('PAGE_TOO_LARGE')
    yield chunk
  }
}

async function readBody(response, signal, types) {
  const contentType = response.headers['content-type'] || ''
  const type = contentType.split(';', 1)[0].trim().toLowerCase()
  if (response.statusCode !== 200 || !types.includes(type)) throw new PageError()
  if (Number(response.headers['content-length']) > maxBytes) throw new PageError('PAGE_TOO_LARGE')
  const encoding = response.headers['content-encoding']?.toLowerCase() || 'identity'
  const decoder = decoders.get(encoding)
  if (!decoder && encoding !== 'identity') throw new PageError()
  const chunks = []
  await pipeline(response, ...(decoder ? [bounded, decoder()] : []), async stream => {
    for await (const chunk of bounded(stream)) chunks.push(chunk)
  }, { signal })
  const charset = contentType.match(/\bcharset\s*=\s*["']?([\w-]+)/i)?.[1]
  return { data: Buffer.concat(chunks), type, charset }
}

async function download(url, options, types, deadline) {
  const timeout = AbortSignal.timeout(deadline)
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  try {
    let target = pageURL(url)
    for (let hop = 0; hop <= 4; hop++) {
      const response = await getPage(target, signal, types)
      try {
        if (!redirects.has(response.statusCode)) {
          const body = await readBody(response, signal, types)
          return { ...body, url: target.href }
        }
        if (!response.headers.location) throw new PageError()
        target = pageURL(response.headers.location, target)
      } finally {
        response.destroy()
      }
    }
    throw new PageError()
  } catch (error) {
    throw error instanceof PageError ? error : new PageError()
  }
}

export async function fetchRecipePage(url, options = {}) {
  const page = await download(url, options, htmlTypes, 12_000)
  try {
    return { html: new TextDecoder(page.charset).decode(page.data), url: page.url }
  } catch {
    throw new PageError()
  }
}

// Require a matching raster signature as well as an allowed HTTP media type.
// The browser's image decoder checks the complete image before it is saved.
function rasterType(data) {
  if (data.length < 16) return
  const head = data.toString('latin1', 0, 16)
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (head.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')) return 'image/png'
  if (/^GIF8[79]a/.test(head)) return 'image/gif'
  if (head.startsWith('RIFF') && /^WEBPVP8[ LX]$/.test(head.slice(8))) return 'image/webp'
  if (/^ftypavi[fs]$/.test(head.slice(4, 12))) return 'image/avif'
}

export async function fetchRecipeImage(url, options = {}) {
  const { data, type } = await download(url, options, imageTypes, 4_000)
  if (rasterType(data) !== type) throw new PageError()
  return 'data:' + type + ';base64,' + data.toString('base64')
}
