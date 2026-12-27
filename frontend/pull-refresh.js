// Handles pull-to-refresh on touch-first devices and shows progress in the cookbook.
import { t } from './i18n.js'

const threshold = 80
const messages = {
  pull: ['Pull to refresh', 'Tirez pour actualiser', 'Zum Aktualisieren ziehen'],
  release: ['Release to refresh', 'Relâchez pour actualiser', 'Zum Aktualisieren loslassen'],
  loading: ['Refreshing…', 'Actualisation…', 'Aktualisieren…'],
  updated: ['Updated', 'Mise à jour effectuée', 'Aktualisiert'],
  current: ['Up to date', 'À jour', 'Auf dem neuesten Stand'],
  deferred: ['Finish editing first', 'Terminez la modification', 'Bearbeitung zuerst abschließen'],
  failed: ['Couldn’t refresh', 'Échec de l’actualisation', 'Aktualisierung fehlgeschlagen']
}

// Keep the view and its temporary state intact. Only claim a gesture that
// starts at the top and moves down, leaving regular scrolling and zoom alone.
export function setupPullRefresh(refresh, win = window) {
  const doc = win.document
  const touch = win.matchMedia('(pointer: coarse)')
  const badge = doc.querySelector('#pull-refresh')
  const label = badge.querySelector('span')
  const symbol = badge.querySelector('use')
  let drag, loading = false, dismiss, listeners

  function show(state, icon = 'chevron') {
    if (badge.dataset.state === state) return
    win.clearTimeout(dismiss)
    if (state) badge.dataset.state = state
    else delete badge.dataset.state
    label.textContent = state ? t(...messages[state]) : ''
    symbol.setAttribute('href', '#' + icon)
    badge.style.removeProperty('--pull-offset')
  }

  async function run() {
    loading = true
    show('loading', 'refresh')
    let result
    try { result = await refresh() } catch { result = 'failed' }
    loading = false
    if (!touch.matches) return
    const success = result === 'updated' || result === 'current'
    if (success) show(result, 'tick')
    else show(result === 'deferred' ? 'deferred' : 'failed', 'cross')
    dismiss = win.setTimeout(() => show(), success ? 1250 : 2400)
  }

  function atTop() {
    return win.scrollY <= 1 && !doc.hidden && !(win.visualViewport?.scale > 1) &&
      !doc.querySelector('dialog[open]')
  }

  function stop() {
    if (!drag) return
    if (drag.active) show()
    drag = null
    doc.removeEventListener('touchmove', move)
  }

  function start(event) {
    if (event.touches.length !== 1) return stop()
    if (drag || loading || event.defaultPrevented || !atTop()) return
    const target = event.target
    if (!target.closest || target.closest('input, textarea, select, [contenteditable], dialog')) return
    const point = event.touches[0]
    drag = { x: point.clientX, y: point.clientY }
    // Install a blocking listener only while a pull is possible.
    doc.addEventListener('touchmove', move, { passive: false })
  }

  function move(event) {
    if (!drag) return
    if (event.touches.length !== 1) return stop()
    const point = event.touches[0]
    const dy = point.clientY - drag.y
    const dx = Math.abs(point.clientX - drag.x)
    if (!drag.active && dy === 0 && dx === 0) return
    if (dy <= 0 || dx >= dy || !atTop() || event.defaultPrevented) return stop()
    if (event.cancelable) event.preventDefault()
    drag.active = true
    drag.ready = dy >= threshold
    show(drag.ready ? 'release' : 'pull')
    // Ease the badge into place, with a little resistance past the threshold.
    const offset = dy < threshold ? (dy - threshold) * 0.8 : Math.min(20, (dy - threshold) * 0.2)
    badge.style.setProperty('--pull-offset', offset + 'px')
  }

  function end(event) {
    if (!drag) return
    if (drag.active && event.cancelable) event.preventDefault()
    const ready = drag.ready && !event.touches.length && atTop()
    stop()
    if (ready) void run()
  }

  // Follow the primary input when a tablet switches between touch and desktop mode.
  function configure() {
    listeners?.abort()
    stop()
    doc.documentElement.classList.toggle('pull-enabled', touch.matches)
    if (!touch.matches) return show()
    listeners = new AbortController()
    const { signal } = listeners
    doc.addEventListener('touchstart', start, { passive: true, signal })
    doc.addEventListener('touchend', end, { passive: false, signal })
    doc.addEventListener('touchcancel', stop, { signal })
    doc.addEventListener('visibilitychange', stop, { signal })
    win.addEventListener('blur', stop, { signal })
    win.addEventListener('hashchange', stop, { signal })
  }
  configure()
  touch.addEventListener('change', configure)
}
