// Sets up deployment credentials and runs SFTP transfers against the pinned hosting server.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const settings = join(process.env.LOCALAPPDATA || join(homedir(), '.config'), 'PieceOfCake', 'hosting')
export const targetFile = join(settings, 'target.json')
const identity = join(settings, 'sftp')
const knownHosts = join(settings, 'known_hosts')

export function setup() {
  mkdirSync(settings, { recursive: true, mode: 0o700 })
  if (process.platform === 'win32') {
    const sid = execFileSync('whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).match(/S-1-[\d-]+/)[0]
    execFileSync('icacls.exe', [settings, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F'])
  }
  if (!existsSync(identity)) {
    execFileSync('ssh-keygen', ['-q', '-t', 'rsa', '-b', '3072', '-N', '', '-C', 'pieceofcake', '-f', identity])
  }
  const pub = join(settings, 'pieceofcake-public.txt')
  writeFileSync(pub, execFileSync('ssh-keygen', ['-e', '-f', identity + '.pub', '-m', 'RFC4716']))
  if (!existsSync(targetFile)) {
    const example = { server: '', login: '', webroot: 'public_html', home: '', hostname: '' }
    writeFileSync(targetFile, JSON.stringify(example, null, 2) + '\n', { flag: 'wx' })
  }
  console.log('Register the SFTP public key with your host (OpenSSH or RFC 4716)\n' + identity + '.pub\n' + pub)
  console.log('Set server, login, webroot, home and hostname in\n' + targetFile)
}

// The hostname becomes both a PHP string literal and the destination for admin verification.
export function siteHostname(value) {
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
  if (typeof value !== 'string' || value.length > 253 || !/\.[a-z][a-z0-9-]*$/i.test(value) ||
      !value.split('.').every(part => label.test(part))) {
    throw Error('Set hostname to the public DNS name without a scheme, port or path in target.json.')
  }
  return value.toLowerCase()
}

export function target() {
  if (!existsSync(targetFile)) throw Error('Run npm run hosting:setup first.')
  const config = JSON.parse(readFileSync(targetFile, 'utf8').replace(/^\uFEFF/, ''))
  if (!/^[\w-]+(?:\.[\w-]+)+$/.test(config.server ?? '') || !/^[\w][\w.-]*$/.test(config.login ?? '')) {
    throw Error('Set server and login in ' + targetFile + '. Do not put passwords in this file.')
  }
  const relative = /^[a-zA-Z0-9_][a-zA-Z0-9._-]*(?:\/[a-zA-Z0-9_][a-zA-Z0-9._-]*)*$/
  if (typeof config.webroot !== 'string' || !relative.test(config.webroot) ||
      config.webroot.split('/')[0] === 'pieceofcake-private') {
    throw Error('Set webroot to a public directory relative to the SFTP home in target.json.')
  }
  if (typeof config.home !== 'string' || !config.home.startsWith('/') || !relative.test(config.home.slice(1))) {
    throw Error('Set home to the absolute server path of the SFTP home in target.json.')
  }
  config.hostname = siteHostname(config.hostname)
  return config
}

// Use a single OpenSSH batch per phase. A failed operation stops the batch.
export function batch(args, commands, cwd) {
  if (!commands.length) return ''
  const result = spawnSync('sftp', ['-q', '-b', '-', ...args], {
    cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024,
    input: commands.map(c => '@' + c + '\n').join(''), timeout: 15 * 60 * 1000
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('SFTP failed. ' + result.stderr.trim())
  return result.stdout
}

export function connect({ login, server }, first = false) {
  const pin = knownHosts.replaceAll('\\', '/')
  if (!first && !existsSync(pin)) throw Error('Run npm run hosting:inspect first to pin the host key.')
  const args = ['-F', 'none', '-P', '22', '-i', identity,
    '-oIdentitiesOnly=yes', '-oBatchMode=yes', '-oConnectTimeout=12', '-oServerAliveInterval=20',
    '-oUpdateHostKeys=no', '-oUserKnownHostsFile="' + pin + '"',
    '-oStrictHostKeyChecking=' + (first ? 'accept-new' : 'yes'), login + '@' + server]
  return (commands, cwd) => batch(args, commands, cwd)
}

export function fingerprint() {
  return execFileSync('ssh-keygen', ['-lf', knownHosts], { encoding: 'utf8' }).trim()
}

export function listing(sftp, path) {
  const entries = new Map()
  for (const line of sftp(['ls -lan ' + path]).split(/\r?\n/).filter(Boolean)) {
    const start = line.indexOf(' ' + path + '/')
    if (start < 0) throw Error('Unexpected SFTP directory format in ' + path + '. No changes made.')
    const name = line.slice(start + path.length + 2)
    if (name !== '.' && name !== '..') entries.set(name, line[0])
  }
  return entries
}
