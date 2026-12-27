// Runs hosting setup, deployment, verification, rollback and backup commands for npm.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { setup, target, fingerprint, connect, listing } from './sftp.mjs'
import { storage, pack, adminPasswordFile } from './release.mjs'

try {
  const action = process.argv[2]
  if (action === 'setup') {
    setup()
  } else if (action === 'admin-password') {
    execFileSync('clip.exe', { input: readFileSync(adminPasswordFile, 'utf8').trim(), windowsHide: true })
    console.log('Admin password copied to the Windows clipboard.')
  } else if (action === 'inspect') {
    const config = target()
    const sftp = connect(config, true)
    const home = listing(sftp, '.')
    console.log('SFTP host key pinned on first use\n' + fingerprint())
    if (home.get(config.webroot.split('/')[0]) !== 'd') throw Error('Check the SFTP account and webroot in target.json.')
    const web = listing(sftp, config.webroot)
    console.log(config.webroot + ' contains ' + [...web.keys()].join(', '))
    console.log('Private folder ' + (home.has(storage) ? 'exists' : 'absent'))
    if (web.get('pieceofcake') === 'd') console.log('App folder contains ' + [...listing(sftp, config.webroot + '/pieceofcake').keys()].join(', '))
  } else {
    if (!['deploy', 'rollback', 'enable-ai', 'enable-costs', 'verify', 'backup'].includes(action)) throw Error('Unknown deployment action.')
    if (action === 'enable-costs' && process.argv.length !== 3) throw Error('Use hosting:costs without arguments. Keep credentials in the private hosting folder.')
    const config = target()
    const sftp = connect(config)
    const { publish, verifyHosted, enableAI, enableCosts, backup } = await import('./publish.mjs')
    if (action === 'backup') backup(sftp, config)
    if (action === 'verify') await verifyHosted(sftp, config)
    if (action === 'enable-ai') await enableAI(sftp, config, process.argv[3])
    if (action === 'enable-costs') enableCosts(sftp, config)
    if (action === 'rollback') await publish(sftp, config)
    if (action === 'deploy') {
      const run = args => execFileSync(process.execPath, args, { stdio: 'inherit' })
      run(['--test', '--test-reporter=dot'])
      run(['node_modules/vite/bin/vite.js', 'build', '--mode', 'hosted'])
      await publish(sftp, config, pack())
    }
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
