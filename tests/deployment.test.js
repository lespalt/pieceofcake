// Exercises publishing, reporting setup, rollback, recovery and backups on a simulated hosting account.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pbkdf2Sync } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

// The deploy CLI is tested in an isolated process with an in-memory remote.
// No real hosting configuration, authentication data or network access.
test('an update, rollback, recovery and backup stay inside the app directories', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'pieceofcake-host-test-'))
  const prev = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = temp
  t.after(() => {
    if (prev === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = prev
    rmSync(temp, { recursive: true, force: true })
  })
  const { settings } = await import('../deploy/sftp.mjs')
  assert.ok(settings.startsWith(temp))
  mkdirSync(settings, { recursive: true })
  const { publish, backup, verifyHosted, enableCosts } = await import('../deploy/publish.mjs')
  const { storage, digest, adminPasswordFile, accountLayout } = await import('../deploy/release.mjs')
  const config = { webroot: 'public_html', home: '/home/example', login: 'test', hostname: 'cookbook.example.org' }
  const remote = new Map([['public_html', null], ['public_html/index.htm', 'homepage']])
  const activations = []
  let objectWrites = 0
  function sftp(commands, cwd = '.') {
    let output = ''
    for (const command of commands) {
      const [op, a, b] = command.split(' ')
      if (op === 'ls') {
        const prefix = b === '.' ? '' : b + '/'
        for (const [path, data] of remote) {
          if (!path.startsWith(prefix) || path.slice(prefix.length).includes('/')) continue
          output += (data === null ? 'd' : '-') + 'rw ' + b + '/' + basename(path) + '\n'
        }
      } else if (op === 'get') {
        assert.doesNotMatch(a, /(?:admin|access|members)\.json|openai(?:-admin)?\.key|openai-costs\.json/)
        writeFileSync(join(cwd, b), remote.get(a))
      }
      else if (op === 'mkdir') remote.set(a, null)
      else if (op === 'put') remote.set(b, readFileSync(join(cwd, a)))
      else if (op === 'rename') {
        assert(!remote.has(b))
        if (b.includes('/activations/')) activations.push(String(remote.get(a)))
        if (b.includes('/objects/')) objectWrites++
        for (const [key, data] of [...remote]) {
          if (key === a || key.startsWith(a + '/')) {
            remote.set(b + key.slice(a.length), data)
            remote.delete(key)
          }
        }
      } else assert.equal(op, 'chmod')
    }
    return output
  }
  const build = { id: 'a'.repeat(24), objects: new Map([[digest('test'), 'frontend/assets/cake.svg']]), code: { [accountLayout]: '1', 'app.php': 'test' } }
  const verify = async id => assert.equal(activations.at(-1), id)
  const reportingKey = 'sk-admin-' + 'x'.repeat(32)
  const keyFile = join(settings, 'openai-admin.key')
  const scopeFile = join(settings, 'openai-costs.json')
  const project = { project_id: 'proj_example' }
  writeFileSync(keyFile, reportingKey)
  writeFileSync(scopeFile, JSON.stringify(project))
  await publish(sftp, config, build, verify)
  await t.test('only explicit setup uploads a project-scoped reporting key into private storage', t => {
    const keyPath = storage + '/openai-admin.key'
    const scopePath = storage + '/openai-costs.json'
    assert.ok(!remote.has(keyPath) && !remote.has(scopePath))
    assert.ok(![...remote.values()].some(content => String(content).includes(reportingKey)))
    const logs = []
    t.mock.method(console, 'log', (...args) => logs.push(args.join(' ')))
    const transfers = []
    const transfer = (commands, cwd) => {
      if (commands.some(command => command.startsWith('put '))) transfers.push(...commands)
      return sftp(commands, cwd)
    }
    const run = () => enableCosts(transfer, config)
    writeFileSync(keyFile, 'sk-proj-' + 'a'.repeat(32))
    assert.throws(run, /Admin API key/)
    writeFileSync(keyFile, reportingKey + '\r\n')
    writeFileSync(scopeFile, reportingKey)
    assert.throws(run, error => /openai-costs.json/.test(error.message) && !error.message.includes(reportingKey))
    for (const invalid of [null, {}, { project_id: '' }, { ...project, api_key_id: '' },
      { ...project, api_key_id: reportingKey }, { ...project, secret: reportingKey }]) {
      writeFileSync(scopeFile, JSON.stringify(invalid))
      assert.throws(run, /openai-costs.json/)
    }
    writeFileSync(scopeFile, JSON.stringify(project))
    assert.throws(() => enableCosts(transfer, { ...config, hostname: 'other.example.org' }), /entry point has changed/)
    assert.throws(run, /Costs tab/)
    for (const file of ['costs.php', 'billing.php', 'pricing.php']) remote.set(storage + '/releases/' + build.id + '/' + file, 'test')
    assert.equal(transfers.length, 0)
    run()
    assert.equal(String(remote.get(keyPath)), reportingKey)
    assert.deepEqual(JSON.parse(remote.get(scopePath)), project)
    assert.equal(remote.has(storage + '/openai.key'), false)
    assert.deepEqual(transfers.map(command => command.split(' ')[0]), ['put', 'chmod', 'put', 'chmod', 'rename', 'rename'])
    for (const [put, rename, path] of [[0, 4, scopePath], [2, 5, keyPath]]) {
      const stage = transfers[put].split(' ')[2]
      assert.ok(stage.startsWith(storage + '/stage-'))
      assert.equal(transfers[put + 1], 'chmod 600 ' + stage)
      assert.equal(transfers[rename], 'rename ' + stage + ' ' + path)
    }
    assert.throws(run, /already exist/)
    remote.delete(keyPath)
    assert.throws(run, /already exist/)
    remote.delete(scopePath)
    const scoped = { ...project, api_key_id: 'key_example' }
    writeFileSync(scopeFile, '\uFEFF' + JSON.stringify(scoped))
    run()
    assert.deepEqual(JSON.parse(remote.get(scopePath)), scoped)
    assert.ok(![...logs, ...transfers].some(text => text.includes(reportingKey)))
    assert.ok(!readdirSync(settings).some(file => file.startsWith('stage-')))
  })
  const entry = String(remote.get('public_html/pieceofcake/index.php'))
  assert.ok(entry.includes("const ORIGIN = 'https://cookbook.example.org';"))
  assert.ok(entry.includes("$home = '/home/example/pieceofcake-private';"))
  await assert.rejects(verifyHosted(sftp, { ...config, hostname: 'other.example.org' }), /entry point has changed/)
  const passwordFile = join(settings, 'household-password.txt')
  assert.equal(existsSync(passwordFile), false)
  assert.equal(remote.has(storage + '/access.json'), false)
  assert.equal(remote.has(storage + '/users'), false, 'PHP creates this directory atomically')
  const adminFile = storage + '/admin.json'
  assert.ok(remote.has(adminFile))
  const admin = readFileSync(adminPasswordFile, 'utf8')
  const adminAccess = remote.get(adminFile)
  assert.ok(admin.length >= 16)
  assert.ok(![...remote.values()].some(content => String(content).includes(admin)))
  const { salt, hash } = JSON.parse(adminAccess)
  assert.equal(pbkdf2Sync(admin, salt, 600000, 32, 'sha256').toString('hex'), hash)
  rmSync(adminPasswordFile)
  await assert.rejects(publish(sftp, config, build, verify), /Restore admin-password/)
  writeFileSync(adminPasswordFile, admin)

  // Simulate an existing shared server and a sensitive local file which the
  // new publisher must neither change nor depend on.
  remote.delete(storage + '/releases/' + build.id + '/' + accountLayout)
  writeFileSync(passwordFile, 'old fixture')
  const photo = digest('fixture')
  const kitchen = JSON.stringify({ version: 3, kitchen: { recipes: [{ photo }], groceries: [], favorites: [], pantry: [] } })
  remote.set(storage + '/photos', null)
  remote.set(storage + '/photos/' + photo, 'damaged')
  remote.set(storage + '/access.json', 'legacy access')
  remote.set(storage + '/kitchen.json', kitchen)
  remote.set(storage + '/openai.key', 'offline marker')
  const isolated = { ...build, id: 'b'.repeat(24) }
  await assert.rejects(publish(sftp, config, isolated, verify), /photo check failed/)
  assert.deepEqual(activations, [build.id])
  remote.set(storage + '/photos/' + photo, 'fixture')
  const folder = join(settings, 'backups')
  const complete = () => readdirSync(folder).map(name => join(folder, name))
    .filter(path => existsSync(join(path, 'complete.json')))
  await publish(sftp, config, isolated, async id => {
    await verify(id)
    const [backup] = complete()
    assert.deepEqual(readdirSync(backup).sort(), ['complete.json', 'kitchen.json', 'photos'])
    assert.equal(readFileSync(join(backup, 'photos', photo), 'utf8'), 'fixture')
    assert.equal(JSON.parse(readFileSync(join(backup, 'complete.json'))).sha256, digest(kitchen))
  })
  assert.equal(readFileSync(passwordFile, 'utf8'), 'old fixture')
  assert.equal(remote.get(storage + '/access.json'), 'legacy access')
  await assert.rejects(publish(sftp, config, undefined, verify), /without isolated accounts/)
  assert.deepEqual(activations, [build.id, isolated.id])

  const ids = ['1'.repeat(32), '2'.repeat(32)]
  remote.set(storage + '/users', null)
  remote.set(storage + '/users/members.json', 'private')
  for (const id of ids) {
    const path = storage + '/users/' + id
    remote.set(path, null)
    remote.set(path + '/photos', null)
    remote.set(path + '/photos/' + photo, 'fixture')
    remote.set(path + '/kitchen.json', JSON.stringify({ ...JSON.parse(kitchen), version: Number(id[0]) }))
  }
  const next = { ...build, id: 'c'.repeat(24) }
  await publish(sftp, config, next, verify)
  await publish(sftp, config, undefined, verify)
  await assert.rejects(publish(sftp, config, next, async id => {
    if (id === next.id) throw Error('Simulated check failure')
    await verify(id)
  }), /Simulated check/)
  assert.equal(objectWrites, 1)
  assert.deepEqual(activations, [build.id, isolated.id, next.id, isolated.id, next.id, isolated.id])
  assert.equal(remote.get(storage + '/kitchen.json'), kitchen)
  assert.equal(remote.get(storage + '/openai.key'), 'offline marker')
  assert.equal(remote.get(adminFile), adminAccess)
  assert.equal(readFileSync(adminPasswordFile, 'utf8'), admin)
  assert.equal(remote.get('public_html/index.htm'), 'homepage')
  assert.equal(complete().length, 1)
  backup(sftp, config)
  const result = complete().find(path => existsSync(join(path, ids[0])))
  assert.deepEqual(JSON.parse(readFileSync(join(result, 'complete.json'))), { accounts: ids })
  for (const id of ids) {
    assert.deepEqual(readdirSync(join(result, id)).sort(), ['complete.json', 'kitchen.json', 'photos'])
    assert.equal(readFileSync(join(result, id, 'photos', photo), 'utf8'), 'fixture')
    assert.equal(JSON.parse(readFileSync(join(result, id, 'kitchen.json'))).version, Number(id[0]))
  }

  // Simulate verification failure on a first upgrade. An old release must
  // never come back online after the new account folders have been made.
  remote.delete(storage + '/releases/' + isolated.id + '/' + accountLayout)
  await assert.rejects(publish(sftp, config, next, async () => { throw Error('check failed') }), /check failed/)
  assert.equal(activations.at(-1), 'off')
  remote.set('public_html/pieceofcake/other.html', 'unrelated')
  await assert.rejects(publish(sftp, config, next, verify), /Unrecognized files/)
  assert.equal(activations.length, 8)
})
