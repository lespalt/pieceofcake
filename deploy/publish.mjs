// Publishes and verifies releases, provisions private OpenAI keys and backs up account data.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { listing, settings, siteHostname } from './sftp.mjs'
import { accountLayout, adminPasswordFile, bootstrap, digest, newAccess, storage } from './release.mjs'

const nonce = () => randomBytes(10).toString('hex')
const paths = ['objects', 'releases', 'activations', 'sessions']
function check(condition, message) {
  if (!condition) throw Error(message)
}

function temporary(action) {
  const dir = mkdtempSync(join(settings, 'stage-'))
  try { return action(dir) } finally {
    for (const name of readdirSync(dir)) unlinkSync(join(dir, name))
    rmdirSync(dir)
  }
}

function inspect(sftp, { webroot, home, hostname }, install) {
  const site = webroot + '/pieceofcake'
  const entry = bootstrap(home + '/' + storage, hostname)
  const main = listing(sftp, '.')
  let root = main, parent = ''
  for (const part of webroot.split('/')) {
    check(root.get(part) === 'd', 'Expected a real directory at ' + part)
    parent = parent ? parent + '/' + part : part
    root = listing(sftp, parent)
  }
  if (!root.has('pieceofcake') && !main.has(storage) && install) {
    sftp(['mkdir ' + storage, 'chmod 700 ' + storage, 'mkdir ' + site])
  } else {
    check(root.get('pieceofcake') === 'd' && main.get(storage) === 'd', 'Unexpected site or private directory. Inspect before continuing.')
  }
  const web = listing(sftp, site)
  const files = listing(sftp, storage)
  if (install && !web.size && !files.size) {
    console.log('Initializing the empty app folders.')
    temporary(dir => {
      for (const [file, text] of Object.entries(entry)) writeFileSync(join(dir, file), text)
      sftp(['chmod 700 ' + storage, ...paths.map(p => 'mkdir ' + storage + '/' + p),
        'put .htaccess ' + site + '/.htaccess', 'put index.php ' + site + '/index.php'], dir)
    })
  } else {
    check(paths.every(p => files.get(p) === 'd') && (!files.has('users') || files.get('users') === 'd'),
      'Private site layout is missing or incomplete. Inspect before continuing.')
    if (!files.has('users') && ['access.json', 'kitchen.json', 'members.json'].some(file => files.has(file))) {
      check(files.get('access.json') === '-' && files.get('photos') === 'd' &&
        (!files.has('kitchen.json') || files.get('kitchen.json') === '-'), 'Incomplete legacy data. Inspect before migration.')
    }
    check(web.size === 2 && Object.keys(entry).every(p => web.get(p) === '-'),
      'Unrecognized files in the website folder. Refusing to replace them.')
    temporary(dir => {
      sftp(Object.keys(entry).map(p => 'get ' + site + '/' + p + ' ' + p), dir)
      for (const [p, text] of Object.entries(entry)) {
        const normalize = value => value.replaceAll('\r\n', '\n')
        check(normalize(readFileSync(join(dir, p), 'utf8')) === normalize(text),
          'The public entry point has changed. Check ' + p + ' before proceeding.')
      }
    })
  }
  return files
}

// Administrators handle verification. No member password is needed or created.
function provisionAdmin(sftp, files) {
  if (files.has('admin.json')) {
    check(files.get('admin.json') === '-', 'Unexpected admin account file type.')
    check(existsSync(adminPasswordFile), 'Restore admin-password.txt on this PC before deploying. The existing admin account was left unchanged.')
    return
  }
  temporary(dir => {
    const stage = storage + '/stage-' + nonce()
    writeFileSync(join(dir, 'admin.json'), newAccess(adminPasswordFile), { flag: 'wx', mode: 0o600 })
    sftp(['put admin.json ' + stage, 'chmod 600 ' + stage, 'rename ' + stage + ' ' + storage + '/admin.json'], dir)
  })
  console.log('Created the admin account. Use npm.cmd run admin:copy on this PC to copy its password.')
}

function upload(sftp, build) {
  const { id, objects, code } = build
  const files = listing(sftp, storage + '/objects')
  const releases = listing(sftp, storage + '/releases')
  const stage = storage + '/stage-' + nonce()
  const missing = [...objects].filter(([hash]) => {
    check(!files.has(hash) || files.get(hash) === '-', 'Unexpected remote asset type.')
    return !files.has(hash)
  })
  console.log('Uploading ' + missing.length + ' of ' + objects.size + ' distinct static files.')
  if (missing.length) {
    const commands = []
    for (const [hash, file] of missing) {
      const absolute = file.replaceAll('\\', '/')
      check(/^[\w./-]+$/.test(absolute), 'Unsupported build path.')
      commands.push('put ' + absolute + ' ' + stage + '.part', 'rename ' + stage + '.part ' + storage + '/objects/' + hash)
    }
    sftp(commands)
  }
  if (releases.has(id)) {
    check(releases.get(id) === 'd', 'Unexpected remote release type.')
    return
  }
  temporary(dir => {
    for (const [name, content] of Object.entries(code)) writeFileSync(join(dir, name), content)
    sftp(['mkdir ' + stage, ...Object.keys(code).map(name => 'put ' + name + ' ' + stage + '/' + name),
      'rename ' + stage + ' ' + storage + '/releases/' + id], dir)
  })
}

function history(sftp) {
  const result = []
  for (const [name, type] of listing(sftp, storage + '/activations')) {
    const match = /^(\d{10})-([a-f0-9]{24}|off)\.live$/.exec(name)
    check(match && type === '-', 'Unexpected file in activation history.')
    result.push({ seq: +match[1], id: match[2] })
  }
  return result.sort((a, b) => b.seq - a.seq)
}

function activate(sftp, current, id) {
  const seq = (current?.seq ?? 0) + 1
  const stage = storage + '/stage-' + nonce()
  const marker = storage + '/activations/' + String(seq).padStart(10, '0') + '-' + id + '.live'
  temporary(dir => {
    writeFileSync(join(dir, 'version'), id)
    sftp(['put version ' + stage, 'rename ' + stage + ' ' + marker], dir)
  })
  return { seq, id }
}

export async function publish(sftp, config, build, test = verify.bind(null, config)) {
  const files = inspect(sftp, config, !!build)
  const [current, previous] = history(sftp)
  if (!build) check(previous && previous.id !== 'off', 'No previous release is available.')
  const id = build?.id ?? previous.id
  if (build) {
    check(build.code[accountLayout] === '1', 'A release with isolated accounts is required.')
    provisionAdmin(sftp, files)
    upload(sftp, build)
  }
  check(existsSync(adminPasswordFile), 'Restore admin-password.txt on this PC before proceeding.')
  // Never reactivate a version which serves the old shared files to all
  // members, including automatic recovery after a failed first migration.
  const isolated = release => release && release !== 'off' &&
    listing(sftp, storage + '/releases/' + release).get(accountLayout) === '-'
  check(isolated(id), 'Refusing to activate a release without isolated accounts.')
  const fallback = isolated(current?.id) ? current.id : 'off'
  if (!files.has('users') && files.has('kitchen.json')) backupLegacy(sftp)
  const enabled = files.has('openai.key')
  if (current?.id === id) return test(id, enabled)
  check(history(sftp)[0]?.seq === current?.seq, 'Another deployment just finished. Run again.')
  console.log('Activating ' + id)
  const next = activate(sftp, current, id)
  try {
    await test(id, enabled)
  } catch (problem) {
    if (history(sftp)[0]?.seq === next.seq) {
      activate(sftp, next, fallback)
      console.error('Switched to ' + (fallback === 'off' ? 'maintenance mode' : fallback) + ' after the failed check.')
      if (fallback !== 'off') await test(fallback, enabled)
    }
    throw problem
  }
}

export async function enableAI(sftp, config, option) {
  check(option === '--local', 'Explicitly pass --local to copy the existing project key.')
  const files = inspect(sftp, config, false)
  check(!files.has('openai.key'), 'An API key already exists. It was left untouched.')
  const [current] = history(sftp)
  check(current && current.id !== 'off', 'Deploy and verify the site before enabling AI.')
  await verify(config, current.id, false)
  // Only this opt-in command may transfer the one named credential.
  const key = parseEnv(readFileSync('.env.local', 'utf8')).PIECE_OF_CAKE_OPENAI_KEY?.trim()
  check(/^sk-[A-Za-z0-9_-]{20,}$/.test(key ?? '') && !key.startsWith('sk-admin-'), 'Missing or invalid OpenAI project key.')
  temporary(dir => {
    const stage = storage + '/stage-' + nonce()
    writeFileSync(join(dir, 'credential'), key, { flag: 'wx', mode: 0o600 })
    sftp(['put credential ' + stage, 'chmod 600 ' + stage, 'rename ' + stage + ' ' + storage + '/openai.key'], dir)
  })
  await verify(config, current.id, true)
}

// Only hosting:costs reads the reporting key. Reject invalid filters to avoid
// silently including other projects or keys in the spending report.
export function enableCosts(sftp, config) {
  const keyName = 'openai-admin.key'
  const scopeName = 'openai-costs.json'
  const key = readFileSync(join(settings, keyName), 'utf8').trim()
  check(/^sk-admin-[A-Za-z0-9_-]{20,}$/.test(key), 'Expected one OpenAI Admin API key in openai-admin.key.')
  let scope
  try {
    scope = JSON.parse(readFileSync(join(settings, scopeName), 'utf8').trim())
  } catch {
    // JSON parser errors can quote pasted credentials.
    throw Error('Create a valid openai-costs.json file in the private hosting folder.')
  }
  check(typeof scope?.project_id === 'string' && /^proj_[A-Za-z0-9_-]+$/.test(scope.project_id) &&
    Object.keys(scope).every(name => ['project_id', 'api_key_id'].includes(name)),
    'Use a project_id and an optional api_key_id in openai-costs.json. Use IDs only.')
  if (Object.hasOwn(scope, 'api_key_id')) {
    check(typeof scope.api_key_id === 'string' && /^key_[A-Za-z0-9_-]+$/.test(scope.api_key_id),
      'Use an API key ID in openai-costs.json or omit api_key_id for the entire project.')
  }

  const files = inspect(sftp, config, false)
  check(!files.has(keyName) && !files.has(scopeName), 'Reporting files already exist on the server. No files replaced.')
  const [current] = history(sftp)
  check(current && current.id !== 'off', 'Deploy the site before enabling cost reports.')
  const release = listing(sftp, storage + '/releases/' + current.id)
  check(['costs.php', 'billing.php', 'pricing.php'].every(file => release.get(file) === '-'),
    'Deploy a release with the Costs tab before enabling cost reports.')
  temporary(dir => {
    // Publish the project filter before the key so an interrupted setup cannot expose unfiltered spend.
    const uploads = [], activate = []
    for (const [file, text] of [[scopeName, JSON.stringify(scope)], [keyName, key]]) {
      const stage = storage + '/stage-' + nonce()
      writeFileSync(join(dir, file), text, { flag: 'wx', mode: 0o600 })
      uploads.push('put ' + file + ' ' + stage, 'chmod 600 ' + stage)
      activate.push('rename ' + stage + ' ' + storage + '/' + file)
    }
    sftp([...uploads, ...activate], dir)
  })
  console.log('Uploaded private cost reporting settings. Check the Costs tab in Administration.')
}

function backupFolder() {
  const backups = join(settings, 'backups')
  mkdirSync(backups, { recursive: true, mode: 0o700 })
  return mkdtempSync(join(backups, new Date().toISOString().replaceAll(':', '-') + '-'))
}

// Each snapshot references immutable photo IDs, so a concurrent save cannot
// change the image files needed by this backup. Never download credentials.
function backupKitchen(sftp, path, folder) {
  sftp(['get ' + path + '/kitchen.json kitchen.json'], folder)
  const snapshot = readFileSync(join(folder, 'kitchen.json'))
  const { version, kitchen } = JSON.parse(snapshot)
  check(Number.isSafeInteger(version) && ['recipes', 'groceries', 'favorites', 'pantry'].every(key => Array.isArray(kitchen?.[key])),
    'Invalid snapshot.')
  const photos = [...new Set(kitchen.recipes.map(r => r.photo).filter(Boolean))]
  check(photos.every(id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)), 'Invalid photo identifier.')
  mkdirSync(join(folder, 'photos'))
  sftp(photos.map(id => 'get ' + path + '/photos/' + id + ' photos/' + id), folder)
  for (const id of photos) check(digest(readFileSync(join(folder, 'photos', id))) === id, 'Backup photo check failed.')
  writeFileSync(join(folder, 'complete.json'), JSON.stringify({ version, sha256: digest(snapshot), photos }, null, 2))
}

function backupLegacy(sftp) {
  const folder = backupFolder()
  backupKitchen(sftp, storage, folder)
  console.log('Verified pre-migration backup saved to ' + folder)
}

export function backup(sftp, config) {
  const files = inspect(sftp, config, false)
  if (!files.has('users')) {
    check(files.get('kitchen.json') === '-', 'No saved data to back up yet.')
    return backupLegacy(sftp)
  }
  const folder = backupFolder()
  const accounts = []
  for (const [id, type] of listing(sftp, storage + '/users')) {
    if (!/^[a-f0-9]{32}$/.test(id)) continue
    check(type === 'd', 'Unexpected account folder type.')
    const path = storage + '/users/' + id
    const entries = listing(sftp, path)
    if (!entries.has('kitchen.json')) continue
    check(entries.get('kitchen.json') === '-' && entries.get('photos') === 'd', 'Incomplete account data.')
    mkdirSync(join(folder, id))
    backupKitchen(sftp, path, join(folder, id))
    accounts.push(id)
  }
  writeFileSync(join(folder, 'complete.json'), JSON.stringify({ accounts }, null, 2))
  console.log('Verified ' + accounts.length + ' account backups in ' + folder)
}

async function withAdmin(get, origin, run) {
  const login = await get('login', 303, {
    method: 'POST', headers: { origin }, body: new URLSearchParams({ username: 'admin', password: readFileSync(adminPasswordFile, 'utf8').trim() })
  })
  const line = login.headers.getSetCookie().findLast(s => s.startsWith('PieceOfCake='))
  check(line && /;\s*secure/i.test(line) && /;\s*httponly/i.test(line) && /samesite=lax/i.test(line), 'Missing secure login cookie.')
  const headers = { cookie: line.split(';')[0] }
  try {
    return await run(headers)
  } finally {
    await get('logout', 303, { method: 'POST', headers: { ...headers, origin } })
    await get('api/kitchen', 401, { headers })
  }
}

async function checkApp(get, headers, id, signIn) {
  const app = await get('', 200, { headers })
  const active = app.headers.get('x-piece-release')
  check(active && (!id || active === id), 'Unexpected release after sign-in.')
  const content = await app.text()
  if ([signIn, content].some(html => html.includes('rel="apple-touch-icon"'))) {
    for (const html of [signIn, content]) {
      check(html.includes('href="./apple-touch-icon.png"') && html.includes('href="./manifest.webmanifest"'), 'Missing Home Screen links.')
    }
    const manifest = await get('manifest.webmanifest', 200)
    check(manifest.headers.get('content-type')?.startsWith('application/manifest+json'), 'Incorrect manifest type.')
    for (const [file, size] of [['apple-touch-icon.png', 180], ['app-192.png', 192], ['app-512.png', 512]]) {
      const icon = await get(file, 200)
      const png = Buffer.from(await icon.arrayBuffer())
      check(icon.headers.get('content-type') === 'image/png' && png.readUInt32BE(16) === size &&
        png.readUInt32BE(20) === size, 'Invalid Home Screen icon ' + file)
    }
  }
  const assets = [...content.matchAll(/(?:src|href)="\.\/(assets\/[\w.-]+\.(?:js|css))"/g)].map(m => m[1])
  check(assets.some(path => path.endsWith('.js')) && assets.some(path => path.endsWith('.css')) &&
    content.includes('id="admin-panel"'), 'Missing admin app entry files.')
  await get(assets[0], 401)
  for (const path of assets) {
    const response = await get(path, 200, { headers })
    const type = path.endsWith('.js') ? 'text/javascript' : 'text/css'
    check(response.headers.get('content-type')?.split(';')[0] === type, 'Incorrect media type at ' + path)
    const data = Buffer.from(await response.arrayBuffer())
    check(data.length > 100 && response.headers.get('etag')?.includes(digest(data)), 'Asset failed integrity check at ' + path)
  }
  await get('api/kitchen', 403, { headers })
  await get('api/photos/' + '0'.repeat(64), 403, { headers })
  await get('api/recipe', 403, { method: 'POST', headers: { ...headers, origin: 'https://example.invalid' } })
  return active
}

async function checkStatistics(get, headers) {
  const stats = await (await get('api/stats', 200, { headers })).json()
  check(stats.days && typeof stats.days === 'object' && stats.quota?.limit > 0, 'Site statistics unavailable.')
}

async function checkRecipe(get, headers, enabled, checkModels) {
  const api = await (await get('api/recipe', 200, {
    headers: checkModels ? { ...headers, 'X-Piece-Check': 'models' } : headers
  })).json()
  check(typeof api.enabled === 'boolean' && (enabled === undefined || api.enabled === enabled), 'Unexpected AI configuration.')
  if (checkModels && api.enabled) {
    const codes = Object.values(api.models ?? {})
    check(codes.length >= 1 && codes.every(code => code === 200),
      'Could not confirm all configured models. Check API key permissions and connectivity.')
    console.log('OpenAI model metadata HTTP status', api.models)
  }
  return api.enabled
}

// Deployments need no member credentials and never open anyone's cookbook.
// The accounts endpoint also completes first-use migration before success.
export async function verify({ hostname }, id, enabled, checkModels = false) {
  const origin = 'https://' + siteHostname(hostname)
  const url = origin + '/pieceofcake/'
  async function get(path, status, options = {}) {
    const response = await fetch(url + path, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20000), ...options })
    check(response.status === status, 'Check failed at /' + path + ' (HTTP ' + response.status + ', expected ' + status + ').')
    return response
  }
  const page = await get('', 200)
  const signIn = await page.text()
  check(signIn.includes('name="username"') && signIn.includes('name="password"') &&
    page.headers.get('cache-control')?.includes('no-store'), 'Expected an uncached login page.')
  for (const path of ['api/session', 'api/recipe', 'api/kitchen', 'api/stats',
    'api/admin/accounts', 'api/admin/models', 'api/admin/prompts', 'api/admin/logs', 'api/admin/costs']) await get(path, 401)
  const { active, ai } = await withAdmin(get, origin, async headers => {
    const active = await checkApp(get, headers, id, signIn)
    const session = await (await get('api/session', 200, { headers })).json()
    check(session.username === 'admin' && session.admin === true && session.id === null, 'Unexpected account privileges.')
    await checkStatistics(get, headers)
    const { members } = await (await get('api/admin/accounts', 200, { headers })).json()
    check(Array.isArray(members) && members.every(name => typeof name === 'string' && name !== 'admin'), 'Member list unavailable.')
    const { models } = await (await get('api/admin/models', 200, { headers })).json()
    check(['text', 'photo', 'link', 'translate', 'cover'].every(key => typeof models?.[key] === 'string' && models[key]),
      'Model settings unavailable.')
    const { prompts } = await (await get('api/admin/prompts', 200, { headers })).json()
    check(Array.isArray(prompts) && Object.keys(models).every(task => prompts.some(entry =>
      entry.task === task && entry.model === models[task] && entry.prompt)), 'Inference prompts unavailable.')
    const { events } = await (await get('api/admin/logs', 200, { headers })).json()
    check(Array.isArray(events), 'Admin logs unavailable.')
    return { active, ai: await checkRecipe(get, headers, enabled, checkModels) }
  })
  console.log('Verified ' + url + ' · ' + active + ' · admin access and data separation · AI ' +
    (ai ? 'enabled' : 'off') + ' · no paid requests')
}

// Check the configured hostname against the pinned server before sending admin credentials.
export async function verifyHosted(sftp, config) {
  inspect(sftp, config, false)
  await verify(config, undefined, undefined, true)
}
