// Tests touch and mouse refresh gestures, cancellation and localized feedback.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setPreferences } from '../frontend/i18n.js'
import { setupPullRefresh } from '../frontend/pull-refresh.js'

function page(refresh) {
  const events = new Map()
  const label = {}
  const badge = {
    dataset: {}, style: { setProperty() {}, removeProperty() {} },
    querySelector: name => name === 'span' ? label : { setAttribute() {} }
  }
  const doc = {
    documentElement: { classList: { add() {} } },
    querySelector: selector => selector === '#pull-refresh' ? badge : doc.dialog,
    addEventListener: (type, handler) => events.set(type, handler),
    removeEventListener: type => events.delete(type)
  }
  const win = {
    document: doc, scrollY: 0, visualViewport: { scale: 1 },
    addEventListener: doc.addEventListener,
    setTimeout: fn => { win.dismiss = fn }, clearTimeout() {}
  }
  setupPullRefresh(refresh, win)
  const target = { closest: () => null, matches: () => true }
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
  return { win, doc, events, label, start, move, end, fire, pull, point }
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

test('mouse drags only refresh from page backgrounds', async () => {
  let calls = 0
  const p = page(() => { calls++; return 'current' })
  function drag(props) {
    const claimed = p.fire('mousedown', { ...p.point(20), button: 0, ...props })
    p.fire('mousemove', { ...p.point(150), buttons: 1 })
    p.fire('mouseup')
    return claimed
  }
  assert.equal(drag({ target: { closest: () => null, matches: () => false } }), false)
  assert.equal(drag({ button: 2 }), false)
  assert.equal(calls, 0)
  assert.equal(drag(), true)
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
