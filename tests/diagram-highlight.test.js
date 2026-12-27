// Checks that selecting and clearing diagram steps highlights ingredients without moving the chart.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderDiagram } from '../frontend/diagram.js'

// Just the table and control operations used by the diagram renderer.
function chart(t) {
  const cells = [], buttons = []
  function node(tag) {
    const classes = new Set()
    const attributes = new Map()
    const element = {
      style: { setProperty() {} },
      classList: {
        add: value => classes.add(value),
        remove: value => classes.delete(value),
        toggle: (value, on) => on ? classes.add(value) : classes.delete(value),
        contains: value => classes.has(value),
      },
      setAttribute: (key, value) => attributes.set(key, value),
      getAttribute: key => attributes.get(key),
      append(child) { this.child = child },
      set textContent(value) { this.child = null; this.text = value },
      prepend() {}, replaceChildren() {},
      insertRow: () => node('tr'), insertCell: () => node('td'),
      getBoundingClientRect: () => ({ top: 20, bottom: 1200 }),
    }
    if (tag === 'th' || tag === 'td') cells.push(element)
    if (tag === 'button') buttons.push(element)
    return element
  }
  const arrows = { firstElementChild: {}, lastElementChild: {} }
  const scroll = { scrollWidth: 900, clientWidth: 360 }
  const detail = node('p')
  const elements = {
    '#diagram': { querySelector: () => arrows },
    '#diagram-chart': node('div'),
    '#diagram-scroll': scroll,
    '#diagram-detail': detail,
  }
  globalThis.document = { querySelector: key => elements[key], createElement: node }
  globalThis.window = { innerHeight: 640 }
  globalThis.ResizeObserver = class { observe() {} disconnect() {} }
  t.after(() => {
    delete globalThis.document
    delete globalThis.window
    delete globalThis.ResizeObserver
  })
  return {
    detail, scroll,
    select: text => buttons.find(button => button.title === text).onclick(),
    highlighted: () => cells.filter(cell => cell.classList.contains('matrix-highlight')),
    headers: () => cells.filter(cell => cell.scope === 'row'),
  }
}

test('switches and clears ingredient highlights without moving a scrolled chart', t => {
  const ui = chart(t)
  const steps = [
    { text: 'Preheat oven.' },
    { text: 'Melt.', ingredientIndexes: [0], inputSteps: [] },
    { text: 'Beat.', ingredientIndexes: [1], inputSteps: [] },
    { text: 'Mix.', ingredientIndexes: [2], inputSteps: [] },
    { text: 'Fold the first two preparations together.', inputSteps: [1, 2] },
    { text: 'Combine the first and third preparations.', inputSteps: [1, 3] },
  ]
  const ingredients = ['Butter', 'Eggs', 'Milk']
  renderDiagram(ingredients, ingredients.map(name => ({ name })), steps, steps.map(s => s.text), 'en')
  ui.scroll.scrollLeft = 300
  const [butter, milk, eggs] = ui.headers()
  const hint = ui.detail.text
  ui.select(steps[4].text)
  assert.deepEqual(ui.highlighted(), [butter, eggs])
  assert.equal(ui.detail.text, '5. Fold the first two preparations together.')
  assert.equal(ui.detail.child.text, 'Butter · Eggs')
  ui.select('Mix.')
  assert.deepEqual(ui.highlighted(), [milk])
  ui.select('Mix.')
  assert.deepEqual(ui.highlighted(), [])
  assert.equal(ui.detail.text, hint)
  assert.equal(ui.detail.child, null)
  ui.select('Beat.')
  ui.select('Preheat oven.')
  assert.deepEqual(ui.highlighted(), [])
  assert.equal(ui.scroll.scrollLeft, 300)
})
