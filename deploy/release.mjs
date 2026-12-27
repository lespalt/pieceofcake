// Packages the hosted build, private PHP code and inference templates into a versioned release.
import { createHash, pbkdf2Sync, randomBytes } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { inferenceTemplates } from '../backend/node/provider.js'
import { settings, siteHostname } from './sftp.mjs'

export const storage = 'pieceofcake-private'
export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
export const adminPasswordFile = join(settings, 'admin-password.txt')
export const accountLayout = 'isolated-accounts-v1'

export function newAccess(file) {
  if (!existsSync(file)) writeFileSync(file, randomBytes(18).toString('base64url'), { flag: 'wx', mode: 0o600 })
  const password = readFileSync(file, 'utf8').trim()
  if (password.length < 16 || password.length > 200 || /[\r\n]/.test(password)) throw Error('Use a single 16–200 character password.')
  const salt = randomBytes(20).toString('hex')
  const hash = pbkdf2Sync(password, salt, 600000, 32, 'sha256').toString('hex')
  return JSON.stringify({ salt, hash })
}

// Only known build outputs are distributable. Deployment inputs never include
// the working tree, the dev server, the local data, or any environment file.
const mime = {
  webmanifest: 'application/manifest+json',
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  woff2: 'font/woff2', svg: 'image/svg+xml', webp: 'image/webp',
  jpg: 'image/jpeg', png: 'image/png', txt: 'text/plain; charset=utf-8'
}
const rootFiles = new Set(['index.html', 'apple-touch-icon.png', 'manifest.webmanifest', 'app-192.png', 'app-512.png'])

export function pack(folder = join('dist', 'hosted')) {
  const assets = {}
  const objects = new Map()
  function collect(dir) {
    for (const entry of readdirSync(join(folder, dir)).sort()) {
      const path = dir + entry
      const local = join(folder, path)
      const stat = lstatSync(local)
      if (!/^[\w-][\w.-]*$/.test(entry) || stat.isSymbolicLink()) throw Error('Unsafe build entry ' + path)
      if (stat.isDirectory()) {
        collect(path + '/')
        continue
      }
      const type = mime[extname(path).slice(1)]
      if (!stat.isFile() || typeof type !== 'string' || (!rootFiles.has(path) && !/^(?:assets|licenses)\//.test(path))) {
        throw Error('Unexpected public build file ' + path)
      }
      const bytes = readFileSync(local)
      if (/^(text\/|application\/manifest\+json)/.test(type) &&
          /PIECE_OF_CAKE_OPENAI_KEY|sk-(?:proj-)?[a-zA-Z0-9_-]{32,}|-----BEGIN [^\n]*PRIVATE KEY/.test(bytes.toString())) {
        throw Error('Possible credential in ' + path)
      }
      const hash = digest(bytes)
      assets[path] = { hash, type }
      objects.set(hash, local)
    }
  }
  collect('')
  for (const path of rootFiles) {
    if (!assets[path]) throw Error('Missing ' + path)
  }
  const code = { [accountLayout]: '1', 'assets.json': JSON.stringify(assets), 'templates.json': JSON.stringify(inferenceTemplates()),
    'cake.svg': readFileSync('frontend/assets/cake.svg', 'utf8') }
  for (const file of ['app.php', 'access.php', 'recipe.php', 'fetch.php', 'kitchen.php', 'stats.php',
    'pricing.php', 'costs.php', 'billing.php', 'models.php', 'model-capabilities.php', 'audit.php']) {
    code[file] = readFileSync(join('backend', 'php', file), 'utf8')
  }
  const id = digest(JSON.stringify(code)).slice(0, 24)
  return { id, assets, objects, code }
}

export function bootstrap(home, hostname) {
  if (!/^([A-Za-z]:)?\/[A-Za-z0-9._ /-]+$/.test(home)) throw Error('Invalid private path')
  return {
    // Omit the source header so the pinned public file stays byte-for-byte unchanged.
    '.htaccess': readFileSync('backend/htaccess', 'utf8').replace(/^#[^\r\n]*\r?\n/, ''),
    'index.php': readFileSync('backend/index.php', 'utf8')
      .replaceAll('__SITE_HOST__', siteHostname(hostname))
      .replace('__PRIVATE_PATH__', home)
  }
}
