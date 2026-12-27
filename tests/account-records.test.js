// Checks admin credential separation, upgraded sessions and malformed account records.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newAccess } from '../deploy/release.mjs'

const portable = join(process.env.LOCALAPPDATA ?? '', 'PieceOfCake', 'tools', 'php84', 'php.exe')
const php = existsSync(portable) ? portable : 'php'
const available = spawnSync(php, ['-n', '-r', 'exit(PHP_VERSION_ID >= 80200 ? 0 : 1);']).status === 0

test('only the separate admin credential grants admin access, including for upgraded sessions', { skip: !available }, t => {
  const home = mkdtempSync(join(tmpdir(), 'pieceofcake-accounts-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const credential = name => {
    const file = join(home, name + '.txt')
    writeFileSync(file, 'offline-test-account-' + name)
    return JSON.parse(newAccess(file))
  }
  const shared = credential('shared')
  const admin = credential('admin')
  const member = credential('member')
  writeFileSync(join(home, 'access.json'), JSON.stringify(shared))
  writeFileSync(join(home, 'admin.json'), JSON.stringify(admin))
  writeFileSync(join(home, 'members.json'), JSON.stringify({ alex: { ...member, admin: true } }))
  const script = `
    require 'backend/php/access.php';
    function readJson(string $file): array {
      return json_decode(file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
    }
    $home = $argv[1];
    $shared = accountRecord($home, 'household');
    $admin = accountRecord($home, 'admin');
    $member = accountRecord($home, 'alex');
    $active = ['expires' => time() + 60];
    $resolve = fn(array $session) => sessionAccount($home, $session + $active);
    $tests = [
      $resolve(['version' => $shared['salt'], 'admin' => true]),
      $resolve(['username' => 'household', 'version' => $shared['salt']]),
      $resolve(['username' => 'admin', 'version' => $admin['salt']]),
      $resolve(['username' => 'alex', 'version' => $member['salt'], 'admin' => true]),
      $resolve(['version' => $admin['salt']]),
      $resolve(['username' => 'admin', 'version' => $shared['salt']]),
      $resolve(['username' => 'admin', 'version' => $admin['salt'], 'expires' => time()]),
      $resolve(['username' => 'alex', 'version' => 'previous']),
      $resolve(['username' => 'deleted', 'version' => $member['salt']]),
      $resolve(['username' => null, 'version' => $shared['salt']]),
      hash_equals($admin['hash'], accountHash('offline-test-account-admin', $admin['salt']))
    ];
    echo json_encode($tests);
  `
  const result = JSON.parse(execFileSync(php, ['-n', '-r', script, home], { encoding: 'utf8' }))
  const users = JSON.parse(readFileSync(join(home, 'users', 'members.json')))
  assert.match(users.household.id, /^[a-f0-9]{32}$/)
  assert.match(users.alex.id, /^[a-f0-9]{32}$/)
  assert.notEqual(users.household.id, users.alex.id)
  assert.equal(users.alex.admin, undefined)
  assert.deepEqual(result, [
    null, { username: 'household', admin: false, id: users.household.id }, { username: 'admin', admin: true, id: null },
    { username: 'alex', admin: false, id: users.alex.id }, null, null, null, null, null, null, true
  ])
})

test('a clean installation has no default members and invalid account directories fail closed', { skip: !available }, t => {
  const home = mkdtempSync(join(tmpdir(), 'pieceofcake-new-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const script = `
    require 'backend/php/access.php';
    function readJson(string $file): array {
      return json_decode(file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
    }
    try { echo json_encode(array_keys(readMembers($argv[1]))); }
    catch (Throwable) { echo 'invalid'; }
  `
  const load = () => execFileSync(php, ['-n', '-r', script, home], { encoding: 'utf8' })
  assert.equal(load(), '[]')
  const index = join(home, 'users', 'members.json')
  const record = { salt: 'fixture', hash: '0'.repeat(64), id: '1'.repeat(32) }
  for (const members of [{ alex: { ...record, id: '../' } }, { admin: record }, { alex: record, alex2: record }]) {
    writeFileSync(index, JSON.stringify(members))
    assert.equal(load(), 'invalid')
  }
})
