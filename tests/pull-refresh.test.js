// Tests mobile pull-to-refresh, desktop input, gesture cancellation and localized feedback.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setPreferences } from '../frontend/i18n.js'
import { setupPullRefresh } from '../frontend/pull-refresh.js'

function page(refresh, coarse = true) {
  const events = new Map()
  const classes = new Set()
  const pointer = Object.assign(new EventTarget(), { matches: coarse })
  function setCoarse(matches) {
    pointer.matches = matches
    pointer.dispatchEvent(Object.assign(new Event('change'), { matches }))
  }
  const label = {}
  const badge = {
    dataset: {}, style: { setProperty() {}, removeProperty() {} },
    querySelector: name => name === 'span' ? label : { setAttribute() {} }
  }
  const doc = {
    documentElement: { classList: {
      toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name)
    } },
    querySelector: selector => selector === '#pull-refresh' ? badge : doc.dialog,
    addEventListener(type, handler, { signal } = {}) {
      events.set(type, handler)
      signal?.addEventListener('abort', () => events.delete(type), { once: true })
    },
    removeEventListener: type => events.delete(type)
  }
  const win = {
    document: doc, scrollY: 0, visualViewport: { scale: 1 },
    matchMedia(query) {
      assert.equal(query, '(pointer: coarse)')
      return pointer
    },
    addEventListener: doc.addEventListener,
    setTimeout: fn => { win.dismiss = fn }, clearTimeout() {}
  }
  setupPullRefresh(refresh, win)
  const target = { closest: () => null }
  function fire(type, props = {}) {
    const event = { target, cancelable: true, preventDefault() { this.defaultPrevented = true }, ...props }
    events.get(type)?.(event)
    return !!event.defaultPrevented
  }
  const point = (y, x = 0) => ({ clientY: y, clientX: x })
  const start = props => fire('touchstart', { touches: [point(0)], ...props })
  const move = (y, x) => fire('touchmove', { touches: [point(y, x)] })
  const end = () => fire('touchend', { touches: [] })
  function pull(props) { start(props); move(100); end() }
  return { win, doc, events, classes, setCoarse, label, start, move, end, fire, pull, point }
}

test('pulling at the top refreshes once on release and displays the actual result', async () => {
  let finish, calls = 0
  const p = page(() => new Promise(resolve => { calls++; finish = resolve }))
  p.start()
  assert.equal(p.move(35), true)
  assert.equal(p.label.textContent, 'Pull to refresh')
  p.move(100)
  assert.equal(p.label.textContent, 'Release to refresh')
  assert.equal(calls, 0)
  assert.equal(p.end(), true)
  assert.equal(p.events.has('touchmove'), false)
  assert.equal(p.label.textContent, 'Refreshing…')
  p.pull()
  assert.equal(calls, 1)
  finish('updated')
  await Promise.resolve()
  assert.equal(p.label.textContent, 'Updated')
  p.win.dismiss()
  assert.equal(p.label.textContent, '')
})

test('ordinary scrolls, horizontal swipes, pinches, forms and dialogs are left alone', () => {
  let calls = 0
  const p = page(() => { calls++ })
  p.win.scrollY = 250
  p.start()
  p.win.scrollY = 0
  assert.equal(p.move(180), false)
  p.end()
  p.start()
  assert.equal(p.move(-20), false)
  p.start()
  assert.equal(p.move(90, 100), false)
  p.start()
  p.fire('touchstart', { touches: [p.point(0), p.point(150)] })
  assert.equal(p.move(180), false)
  p.end()
  p.win.visualViewport.scale = 2
  p.pull()
  p.win.visualViewport.scale = 1
  p.pull({ target: { closest: () => true } })
  p.doc.dialog = true
  p.pull()
  assert.equal(calls, 0)
  assert.equal(p.events.has('touchmove'), false)
})

test('a short, reversed or interrupted pull cancels the refresh', () => {
  let calls = 0
  const p = page(() => { calls++ })
  p.start()
  p.move(45)
  p.end()
  p.start()
  p.move(100)
  p.move(45)
  p.end()
  for (const event of ['touchcancel', 'visibilitychange', 'blur', 'hashchange']) {
    p.start()
    p.move(120)
    p.fire(event)
    p.end()
    assert.equal(p.label.textContent, '')
  }
  assert.equal(calls, 0)
})

test('mouse drags never trigger a refresh or suppress default behavior', () => {
  let calls = 0
  for (const coarse of [false, true]) {
    const p = page(() => { calls++ }, coarse)
    assert.equal(p.fire('mousedown', { ...p.point(20), button: 0 }), false)
    assert.equal(p.fire('mousemove', { ...p.point(150), buttons: 1 }), false)
    assert.equal(p.fire('mouseup'), false)
  }
  assert.equal(calls, 0)
})

test('a fine primary pointer leaves desktop overscroll and touch input alone', () => {
  let calls = 0
  const p = page(() => { calls++ }, false)
  assert.equal(p.classes.has('pull-enabled'), false)
  p.start()
  assert.equal(p.move(120), false)
  assert.equal(p.end(), false)
  assert.equal(calls, 0)
})

test('switching to a fine pointer cancels the pull until touch becomes primary again', async () => {
  let calls = 0
  const p = page(() => { calls++; return 'current' })
  assert.equal(p.classes.has('pull-enabled'), true)
  p.start()
  p.move(100)
  p.setCoarse(false)
  assert.equal(p.classes.has('pull-enabled'), false)
  assert.equal(p.events.has('touchmove'), false)
  p.end()
  p.pull()
  assert.equal(calls, 0)
  p.setCoarse(true)
  p.pull()
  await Promise.resolve()
  assert.equal(calls, 1)
  assert.equal(p.label.textContent, 'Up to date')
})

test('failed and deferred refreshes give feedback in the selected language', async () => {
  try {
    for (const [language, result, text] of [
      ['de', 'offline', 'Aktualisierung fehlgeschlagen'],
      ['fr', 'deferred', 'Terminez la modification'],
      ['en', 'login', 'Couldn’t refresh'],
      ['en', 'full', 'Couldn’t refresh']
    ]) {
      setPreferences({ language })
      const p = page(() => result)
      p.pull()
      await Promise.resolve()
      assert.equal(p.label.textContent, text)
    }
  } finally { setPreferences({ language: 'en' }) }
})
