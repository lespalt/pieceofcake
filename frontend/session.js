// Scopes requests and browser storage to the current account and detects session changes.
// Only the hosted build signs in. Development and static exports stay local.
export const hosted = import.meta.env?.MODE === 'hosted'

// Each tab keeps the identity it opened with. The session cookie can change
// in another tab. The server checks this ID against that cookie on each call.
export function accountScope(identity, onExpire, send = (...args) => fetch(...args)) {
  const { id, username, admin } = identity || {}
  if (identity && !(admin === true && username === 'admin' && id === null) &&
      !(admin === false && username && username !== 'admin' && /^[a-f0-9]{32}$/.test(id))) throw Error('Invalid session')
  const lifetime = new AbortController()
  const { signal } = lifetime
  function expire() {
    if (signal.aborted) return
    lifetime.abort()
    onExpire?.()
  }
  return Object.freeze({
    id, username, admin, signal, expire,
    key: name => identity ? name + ':' + (id ?? 'admin') : name,
    async request(path, options = {}) {
      if (identity) {
        signal.throwIfAborted()
        options = { ...options, signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal }
      }
      if (id) {
        const headers = new Headers(options.headers)
        headers.set('X-Piece-Account', id)
        options = { ...options, headers }
      }
      const response = await send(path, options)
      // Members can also get 403 when recipe assistance is disabled.
      if (identity && (response.status === 401 ||
          (response.status === 403 && (admin || path !== './api/recipe')))) expire()
      return response
    }
  })
}

export let account = hosted ? undefined : accountScope(null)

async function readIdentity() {
  const response = await fetch('./api/session', { cache: 'no-store', signal: AbortSignal.timeout(8000) })
  if (response.status === 401) return null
  if (!response.ok) throw Error('Could not check the session')
  return response.json()
}

export async function connect(expired) {
  const current = await readIdentity()
  if (!current) throw Error('Please sign in again')
  account = accountScope(current, expired)
  const { signal, expire } = account
  async function check() {
    if (document.hidden) return
    try {
      const next = await readIdentity()
      if (!next || next.id !== account.id || next.admin !== account.admin) expire()
    } catch { /* Transient network errors leave this tab and unsaved edits intact. */ }
  }
  document.addEventListener('visibilitychange', check, { signal })
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
  // An open editor pauses ordinary kitchen polling.
  const timer = setInterval(() => {
    if (current.admin || document.querySelector('dialog[open]')) void check()
  }, 60000)
  signal.addEventListener('abort', () => clearInterval(timer))
  if ('BroadcastChannel' in window) {
    const channel = new BroadcastChannel('piece-of-cake:' + new URL('.', location.href).pathname)
    channel.onmessage = event => {
      if (event.data === 'logout') expire()
      else void check()
    }
    channel.postMessage('check')
    signal.addEventListener('abort', () => channel.close())
    document.addEventListener('submit', event => {
      if (event.target.id === 'logout' && !event.defaultPrevented) channel.postMessage('logout')
    }, { signal })
  }
}
