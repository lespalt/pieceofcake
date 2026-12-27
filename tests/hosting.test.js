// Checks release packaging and runs the PHP integration and statistics tests offline.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bootstrap, pack } from '../deploy/release.mjs'

function sample(t) {
  const temp = mkdtempSync(join(tmpdir(), 'pieceofcake-test-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const dist = join(temp, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  copyFileSync('frontend/index.html', join(dist, 'index.html'))
  for (const file of ['apple-touch-icon.png', 'manifest.webmanifest', 'app-192.png', 'app-512.png']) {
    copyFileSync(join('frontend', 'public', file), join(dist, file))
  }
  writeFileSync(join(dist, 'assets', 'font.woff2'), 'fixture')
  return { temp, dist }
}

test('the login and cookbook advertise full-size Home Screen icons with a folder-relative launch URL', t => {
  const { dist } = sample(t)
  const { assets, code } = pack(dist)
  for (const html of [code['access.php'], readFileSync(join(dist, 'index.html'), 'utf8')]) {
    assert.match(html, /rel="apple-touch-icon" sizes="180x180" href="\.?\/apple-touch-icon\.png"/)
    assert.match(html, /rel="manifest" href="\.?\/manifest\.webmanifest"/)
    assert.match(html, /name="apple-mobile-web-app-title" content="Piece of Cake"/)
  }
  const manifest = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest')))
  assert.equal(assets['manifest.webmanifest'].type, 'application/manifest+json')
  assert.equal(manifest.start_url, './')
  assert.equal(manifest.scope, './')
  assert.equal(manifest.display, 'standalone')
  assert.deepEqual(manifest.icons.map(icon => icon.sizes), ['192x192', '512x512'])
  for (const { src, sizes } of [{ src: './apple-touch-icon.png', sizes: '180x180' }, ...manifest.icons]) {
    assert.equal(assets[src.slice(2)].type, 'image/png')
    const png = readFileSync(join(dist, src))
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), sizes)
    assert.equal(png[25], 2, 'opaque RGB')
  }
})

test('hosted releases reject stale local translation assets', t => {
  const { dist } = sample(t)
  mkdirSync(join(dist, 'translation'))
  writeFileSync(join(dist, 'translation', 'loader.js'), 'fixture')
  assert.throws(() => pack(dist), /Unexpected public build file/)
})

test('hosted templates support pasted links and omit web search and tool calls', t => {
  const { dist } = sample(t)
  const templates = JSON.parse(pack(dist).code['templates.json'])
  for (const language of ['en', 'fr', 'de']) {
    for (const mode of ['translate', 'text', 'link']) assert.ok(templates[mode + '-' + language])
  }
  for (const [name, body] of Object.entries(templates)) {
    assert.doesNotMatch(name, /^search-/)
    assert.equal(body.tools, undefined)
    assert.equal(body.tool_choice, undefined)
    assert.equal(body.max_tool_calls, undefined)
  }
})

test('releases are repeatable, restrict public files and reject accidental credentials', t => {
  const { dist } = sample(t)
  const build = pack(dist)
  assert.equal(pack(dist).id, build.id)
  assert.equal(build.assets['assets/font.woff2'].type, 'font/woff2')
  const entry = bootstrap('/home/test/private', 'cookbook.example.org')
  assert.deepEqual(Object.keys(entry), ['.htaccess', 'index.php'])
  assert.ok(entry['.htaccess'].startsWith('DirectoryIndex index.php'))
  assert.ok(entry['index.php'].includes("const ORIGIN = 'https://cookbook.example.org';"))
  assert.ok(entry['index.php'].includes("!== 'cookbook.example.org'"))
  assert.ok(entry['index.php'].includes("$home = '/home/test/private';"))
  assert.doesNotMatch(entry['index.php'], /__SITE_HOST__|__PRIVATE_PATH__/)
  assert.throws(() => bootstrap("/bad'", 'cookbook.example.org'), /Invalid/)
  assert.throws(() => bootstrap('/home/test/private', "bad'.example.org"), /hostname/)
  writeFileSync(join(dist, 'index.html'), 'changed')
  assert.notEqual(pack(dist).id, build.id)
  writeFileSync(join(dist, 'index.html'), 'sk-proj-' + 'x'.repeat(50))
  assert.throws(() => pack(dist), /credential/)
  writeFileSync(join(dist, 'index.html'), 'clean')
  writeFileSync(join(dist, '.env.local'), 'test')
  assert.throws(() => pack(dist), /Unsafe/)
})

const portable = join(process.env.LOCALAPPDATA ?? '', 'PieceOfCake', 'tools', 'php84')
const php = existsSync(join(portable, 'php.exe')) ? join(portable, 'php.exe') : 'php'
const flags = php === 'php' ? [] : ['-n', '-d', 'extension_dir=' + join(portable, 'ext'), '-d', 'extension=curl', '-d', 'extension=mbstring']
const available = spawnSync(php, [...flags, '-r', 'exit(PHP_VERSION_ID >= 80200 ? 0 : 1);']).status === 0

test('PHP release passes syntax, adapter, public URL, kitchen and quota checks offline', { skip: !available }, t => {
  const { temp, dist } = sample(t)
  const run = (...args) => execFileSync(php, [...flags, ...args], { encoding: 'utf8' })
  const build = pack(dist)
  for (const [file, text] of Object.entries({ ...build.code, ...bootstrap('/home/test/private', 'cookbook.example.org') })) {
    writeFileSync(join(temp, file), text)
    if (file.endsWith('.php')) run('-l', join(temp, file))
  }
  run('tests/hosting.php', temp)
})

test('hosted pricing covers reviewed models, cache and image splits, and unknown charges', { skip: !available }, t => {
  const { temp, dist } = sample(t)
  for (const [file, text] of Object.entries(pack(dist).code)) writeFileSync(join(temp, file), text)
  execFileSync(php, [...flags, 'tests/pricing.php', temp], { encoding: 'utf8' })
})

test('hosted statistics count validated events and final recipe outcomes without retaining content', { skip: !available }, t => {
  const { temp, dist } = sample(t)
  for (const [file, text] of Object.entries(pack(dist).code)) writeFileSync(join(temp, file), text)
  // Each CLI worker runs through reply() and shutdown just like a PHP request.
  const run = name => execFileSync(php, [...flags, 'tests/hosting-stats.php', temp, name], { encoding: 'utf8' })
  const snapshot = () => JSON.parse(run('snapshot'))
  const initial = snapshot()
  assert.equal(initial.since, null)
  assert.deepEqual(initial.days, {})
  assert.deepEqual(initial.quota, { used: 0, limit: 25 })
  for (const invalid of ['extra', 'page', 'event', 'visit', 'invalid-recipe', 'search']) assert.equal(run(invalid), '400')
  assert.deepEqual(snapshot(), initial)

  const date = days => new Date(Date.parse(initial.today) - days * 86400000).toISOString().slice(0, 10)
  const since = date(100) + 'T02:05:00Z'
  const file = join(temp, 'stats.json')
  writeFileSync(file, JSON.stringify({ since, days: { [date(90)]: { visits: 9 }, [date(89)]: { visits: 1 } } }))
  assert.deepEqual(snapshot().days, { [date(89)]: { visits: 1 } })
  for (const name of ['open', 'reload', 'view']) assert.equal(run(name), '200')
  assert.equal(run('text'), '200')
  assert.equal(run('translate'), '502')
  assert.equal(run('cover'), '502')

  const log = join(temp, 'events.json')
  const events = JSON.parse(readFileSync(log, 'utf8'))
  assert.deepEqual(events.map(e => [e.event, e.task, e.result]), [
    ['inference', 'cover', 'failed'], ['inference', 'translate', 'failed'], ['inference', 'text', 'ok']
  ])
  for (const row of events) {
    assert.ok(row.model && Number.isInteger(row.ms) && row.ms >= 0)
    assert.deepEqual(Object.keys(row).sort(), ['event', 'model', 'ms', 'result', 'task', 'time'])
  }
  assert.doesNotMatch(JSON.stringify(events), /secret|sensitive|private/i)

  const stats = snapshot()
  assert.equal(stats.since, since)
  assert.deepEqual(stats.days[date(89)], { visits: 1 })
  assert.deepEqual(stats.quota, { used: 3, limit: 25 })
  const day = stats.days[stats.today]
  assert.deepEqual(day.views, { groceries: 2, recipe: 1 })
  assert.deepEqual([day.visits, day.loads, day.reloads], [1, 2, 1])
  for (const [mode, ok, reported] of [['text', 1, 1], ['translate', 0, 1], ['cover', 0, 0]]) {
    const { ms, ...counters } = day.ai[mode]
    assert.ok(Number.isInteger(ms) && ms >= 0)
    assert.deepEqual(counters, { ok, failed: 1 - ok, reported, input: 20 * reported, output: 5 * reported })
  }
  const costs = Object.fromEntries(Object.values(day.costs).map(row => [row.task, row]))
  assert.equal(costs.text.model, 'gpt-4.1-2025-04-14')
  assert.equal(costs.text.effort, 'low')
  assert.equal(costs.text.cached, 8)
  assert.equal(costs.text.usd, 0.000068)
  assert.equal(costs.translate.model, 'gpt-6-luna')
  assert.equal(costs.translate.effort, 'medium')
  assert.equal(costs.translate.usd, 0.0000045, 'failed validation still used billed tokens')
  assert.equal(costs.cover.quality, 'low')
  assert.equal(costs.cover.calls, 1)
  assert.equal(costs.cover.priced, 0, 'a missing usage report is an unknown charge')
  assert.equal(costs.cover.reported, 0)
  const quota = join(temp, 'usage')
  writeFileSync(quota, JSON.stringify({ window: stats.today, count: 25 }))
  assert.equal(run('search'), '400')
  assert.equal(run('text'), '429')
  const after = snapshot().days[stats.today]
  assert.equal(after.blocked, 1)
  assert.deepEqual(after.ai, day.ai)
  assert.deepEqual(after.costs, day.costs)
  writeFileSync(quota, JSON.stringify({ window: date(1), count: 25 }))
  assert.equal(snapshot().quota.used, 0)
  writeFileSync(quota, 'malformed')
  assert.equal(snapshot().quota.used, null)
  const saved = readFileSync(file, 'utf8')
  assert.doesNotMatch(saved, /private|sensitive|secret/i)
  assert.ok(!saved.includes(date(90)))

  // An unavailable stats store must not turn a successful recipe into a failure.
  writeFileSync(quota, JSON.stringify({ window: stats.today, count: 0 }))
  writeFileSync(file, 'malformed')
  writeFileSync(log, 'malformed')
  assert.equal(run('text'), '200')
  assert.equal(readFileSync(log, 'utf8'), 'malformed')
  assert.equal(readFileSync(file, 'utf8'), 'malformed')
})
