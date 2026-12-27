// Runs an isolated local PHP site for hosted account tests and browser previews.
// After building the hosted app, start the preview with
//   node tests/helpers/hosted-server.js 42185 dist/hosted
// This only binds loopback and uses disposable fixture credentials. PHP sees
// no real site data, hosting files, API key or development environment.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { bootstrap, newAccess, pack } from '../../deploy/release.mjs'

const portable = join(process.env.LOCALAPPDATA ?? '', 'PieceOfCake', 'tools', 'php84')
const php = existsSync(join(portable, 'php.exe')) ? join(portable, 'php.exe') : 'php'
const flags = php === 'php' ? [] : ['-n', '-d', 'extension_dir=' + join(portable, 'ext'), '-d', 'extension=curl', '-d', 'extension=mbstring']
export const available = spawnSync(php, [...flags, '-r', 'exit(PHP_VERSION_ID >= 80200 ? 0 : 1);']).status === 0
export const demo = { username: 'alex', member: 'demo-member-123456', admin: 'demo-admin-123456' }

async function localAddress(port) {
  const listener = createServer().listen(port, '127.0.0.1')
  await once(listener, 'listening')
  const address = '127.0.0.1:' + listener.address().port
  await new Promise(resolve => listener.close(resolve))
  return address
}

function fixture(folder) {
  mkdirSync(folder)
  copyFileSync('frontend/index.html', join(folder, 'index.html'))
  for (const name of ['apple-touch-icon.png', 'manifest.webmanifest', 'app-192.png', 'app-512.png']) {
    copyFileSync(join('frontend', 'public', name), join(folder, name))
  }
  return folder
}

function stage(dir, address, dist, legacy) {
  const home = join(dir, 'private')
  const { id, objects, code } = pack(dist || fixture(join(dir, 'fixture')))
  const release = join(home, 'releases', id)
  mkdirSync(release, { recursive: true })
  for (const name of ['sessions', 'objects', 'activations']) mkdirSync(join(home, name))
  for (const [file, text] of Object.entries(code)) writeFileSync(join(release, file), text)
  for (const [hash, file] of objects) copyFileSync(file, join(home, 'objects', hash))
  writeFileSync(join(home, 'activations', '1.live'), id)
  function credential(key) {
    const file = join(dir, key + '.txt')
    writeFileSync(file, demo[key])
    return newAccess(file)
  }
  writeFileSync(join(home, 'admin.json'), credential('admin'))
  if (legacy) {
    mkdirSync(join(home, 'photos'))
    writeFileSync(join(home, 'access.json'), credential('member'))
  } else {
    const member = { id: randomBytes(16).toString('hex'), ...JSON.parse(credential('member')) }
    mkdirSync(join(home, 'users', member.id, 'photos'), { recursive: true })
    writeFileSync(join(home, 'users', 'members.json'), JSON.stringify({ [demo.username]: member }))
  }
  // Exercise the real front controller, substituting only the loopback host,
  // the temporary private path and the HTTPS indicator normally set by Apache.
  const router = bootstrap('/home/test/private', 'cookbook.example.org')['index.php']
    .replace("'https://cookbook.example.org'", "'http://" + address + "'")
    .replace("'cookbook.example.org'", "'" + address + "'")
    .replace("'/home/test/private'", "__DIR__ . '/private'")
    .replace("umask(0077);", "umask(0077); $_SERVER['HTTPS'] = 'on';")
  writeFileSync(join(dir, 'router.php'), router)
  mkdirSync(join(dir, 'empty-webroot'))
  return home
}

export async function startHosted({ port = 0, dist, legacy = false } = {}) {
  if (!available) throw Error('PHP 8.2 or newer is required for the local hosted preview.')
  const address = await localAddress(port)
  const url = 'http://' + address + '/pieceofcake/'
  const dir = mkdtempSync(join(tmpdir(), 'pieceofcake-preview-'))
  let server, stopped
  async function close() {
    if (server?.exitCode === null && server.signalCode === null) {
      server.kill()
      await stopped
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
  try {
    const home = stage(dir, address, dist, legacy)
    const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: dir, TMP: dir, TMPDIR: dir }
    server = spawn(php, [...flags, '-S', address, '-t', 'empty-webroot', 'router.php'], {
      cwd: dir, env, windowsHide: true, stdio: 'ignore'
    })
    await once(server, 'spawn')
    stopped = once(server, 'exit')
    for (let attempt = 0; attempt < 75 && server.exitCode === null; attempt++) {
      const page = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(1500) }).catch(() => null)
      if (page) {
        if (page.ok && (await page.text()).includes('name="password"')) return { url, home, close }
        throw Error('Expected the local sign-in page, got HTTP ' + page.status)
      }
      await delay(40)
    }
    throw Error('Could not start the PHP preview on ' + address)
  } catch (error) {
    await close()
    throw error
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && !process.env.NODE_TEST_CONTEXT) {
  const site = await startHosted({ port: Number(process.argv[2] ?? 42185), dist: process.argv[3] ?? 'dist/hosted' })
  console.log('Temporary cookbook at ' + site.url)
  console.log('Demo logins', demo)
  process.once('SIGINT', site.close)
  process.once('SIGTERM', site.close)
}
