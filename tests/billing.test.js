// Runs the hosted Costs API checks offline with a disposable project and injected responses.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const portable = join(process.env.LOCALAPPDATA ?? '', 'PieceOfCake', 'tools', 'php84', 'php.exe')
const php = existsSync(portable) ? portable : 'php'
const available = spawnSync(php, ['-n', '-r', 'exit(PHP_VERSION_ID >= 80200 ? 0 : 1);']).status === 0

for (const scenario of ['configuration', 'reconciliation', 'recovery']) {
  test('private OpenAI costs ' + scenario, { skip: !available }, t => {
    const home = mkdtempSync(join(tmpdir(), 'pieceofcake-billing-'))
    t.after(() => rmSync(home, { recursive: true, force: true }))
    const result = execFileSync(php, ['-n', '-d', 'display_errors=1', 'tests/billing.php', home, scenario], { encoding: 'utf8' })
    assert.equal(result, 'ok')
  })
}
