// Checks serving count detection and updates to linked groceries when a recipe is resized.
import test from 'node:test'
import assert from 'node:assert/strict'
import { servingCount } from '../frontend/servings.js'
import { addItem, makeRecipe, readKitchen, sourceParts, swapIngredient, unlinkChangedLines } from '../frontend/model.js'

const cake = { id: 'cake', ingredients: ['200 g sugar', '2 eggs', 'Salt to taste'], swaps: {} }

test('only clear single servings enable automatic scaling', () => {
  for (const value of ['4', 4, ' 4 servings ', 'Serves 4', 'Yield: 4', 'Servings: 4',
    '4 portions', 'Pour 4 personnes', 'Für 4 Personen', '4 Portionen', '4 people']) {
    assert.equal(servingCount(value), 4, value)
  }
  for (const value of ['', undefined, '0', '-1', '1.5', '12 muffins', 'Makes 12', '4–6 servings',
    '4 to 6', '1 loaf', '8 Stück', '3 douzaines', '1 x 8 inch cake']) {
    assert.equal(servingCount(value), null, String(value))
  }
})

test('changing the headcount updates only the linked groceries, reusing store and aisle', () => {
  const first = makeRecipe([], cake)
  first[0].store = 'REWE'
  first[0].aisle = 'Baking'
  const larger = makeRecipe(first, cake, 1.5)
  assert.deepEqual(larger.map(row => row.name), ['300 g sugar', '3 eggs', 'Salt to taste'])
  assert.deepEqual(larger.map(row => row.sources.length), [1, 1, 1])
  assert.equal(larger[0].store, 'REWE')
  assert.equal(larger[0].aisle, 'Baking')
  assert.deepEqual(makeRecipe(larger, cake, 1.5), larger)
  assert.deepEqual(makeRecipe(larger, cake), first)
  assert.equal(first[0].name, '200 g sugar')
  assert.equal(cake.ingredients[0], '200 g sugar')
})

test('resizing and deleting preserve manual items, shared links and checked items', () => {
  const other = { ...cake, id: 'other', ingredients: ['2 eggs'] }
  const manual = addItem([], '200 g sugar')
  const mixed = makeRecipe(makeRecipe(manual, other), cake)
  mixed[1].checked = true
  const larger = makeRecipe(mixed, cake, 2)
  assert.deepEqual(larger[0], manual[0])
  assert.deepEqual(larger[1].sources, ['other/0'])
  assert.equal(larger[1].checked, true)
  const deleted = unlinkChangedLines(larger, cake, null)
  assert.deepEqual(deleted.map(row => row.name), ['200 g sugar', '2 eggs', '400 g sugar', '4 eggs', 'Salt to taste'])
  assert.deepEqual(deleted[1], larger[1])
  assert.ok(deleted.slice(2).every(row => row.manual && !row.sources.length))
})

test('a scaled shopping snapshot retains its own quantity through reload, swap and restore', () => {
  const data = readKitchen(JSON.parse(JSON.stringify({ recipes: [cake], groceries: makeRecipe([], cake, 0.5) })))
  assert.deepEqual(sourceParts(data.groceries[0].sources[0]), { id: 'cake', index: '0', factor: 0.5 })
  const swapped = swapIngredient(data, data.recipes[0], 0, '150 g honey')
  assert.ok(swapped.groceries.some(item => item.name === '75 g honey'))
  assert.equal(swapped.recipes[0].swaps[0], '150 g honey')
  const restored = swapIngredient(swapped, swapped.recipes[0], 0, '')
  assert.ok(restored.groceries.some(item => item.name === '100 g sugar'))
  assert.deepEqual(restored.recipes, data.recipes)
})
