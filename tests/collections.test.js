// Checks favorite and pantry matching across languages and restocking through the grocery list.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectionKey, hasItem, runningLow, toggleItem } from '../frontend/collections.js'
import { searchIngredients } from '../frontend/ingredients.js'
import { addItem, makeRecipe, swapIngredient } from '../frontend/model.js'

test('every glossary product has one key across languages and its own place on the list', () => {
  const seen = new Set()
  for (const { en, ca, de } of searchIngredients()) {
    const key = collectionKey(en)
    assert.ok(key)
    assert.equal(collectionKey(ca), key, ca)
    assert.equal(collectionKey(de), key, de)
    assert.ok(!seen.has(key), en)
    seen.add(key)
  }
})

test('quantities, unit systems, spoken amounts and plurals do not create duplicate products', () => {
  for (const [first, ...others] of [
    ['milk', '1 cup (250 mL) milk', 'une tasse de lait', 'MILCH — 2 L', 'Milk 1L', 'half a cup of milk'],
    ['egg', '2 large eggs', 'Œufs — 6', 'drei Eier'],
    ['Apple', '3 Äpfel', 'pommes — 2'],
    ['olive oil', '1 EL Olivenöl', '1 c. à thé d’huile d’olive'],
    ['sugar', '½ tasse de sucre', '1¼ Tassen Zucker', '2 CUPS  OF  SUGAR'],
    ['canned tomatoes', '1 Dose Tomaten', '2 cans of tomatoes', 'tomates en conserve'],
    ['coconut milk', '1 can of coconut milk', 'Kokosmilch'],
    ['salmon', '1 lb. Lachs (siehe Hinweis 1)'],
    ['Hand soap', '  500 mL HAND   SOAP  ', 'Hand Soap — 1 bottle']
  ]) {
    for (const other of others) assert.ok(hasItem([first], other), other)
  }
})

test('distinct products keep their brand, type, strength and other modifiers', () => {
  for (const names of [
    ['Milk', 'whole milk', 'oat milk', '2% milk', 'lactose-free milk', 'Acme milk'],
    ['3 tomatoes', '1 can tomatoes', 'tomato paste', 'frozen tomatoes'],
    ['Flour', 'flour type 405', 'flour type 550', 'almond flour'],
    ['Hand soap', 'Dish soap', 'Soap', '7-Up']
  ]) assert.equal(new Set(names.map(collectionKey)).size, names.length)
})

test('favorites and pantry are independent and preserve the original wording', () => {
  const favorites = Object.freeze(toggleItem([], '2 tasses de lait'))
  const pantry = toggleItem([], 'Milch — 1 L')
  assert.deepEqual(favorites, ['2 tasses de lait'])
  assert.deepEqual(pantry, ['Milch — 1 L'])
  assert.deepEqual(toggleItem(favorites, '1 cup milk'), [])
  assert.deepEqual(toggleItem(pantry, 'oat milk'), ['Milch — 1 L', 'oat milk'])
  assert.deepEqual(toggleItem(['Eier', 'egg', 'butter'], 'œufs'), ['butter'])
  assert.deepEqual(toggleItem(favorites, '   '), favorites)
  assert.equal(hasItem(favorites, ''), false)
  assert.deepEqual(favorites, ['2 tasses de lait'])
  assert.deepEqual(pantry, ['Milch — 1 L'])
})

test('running low adds a grocery once and leaves other products alone', () => {
  const original = Object.freeze(addItem([], 'oat milk'))
  const next = runningLow(original, 'Lait — 1 L')
  assert.deepEqual(next, addItem(original, 'Lait — 1 L'))
  assert.deepEqual(runningLow(next, 'Milch'), next)
  assert.deepEqual(runningLow(next, ''), next)
  assert.equal(original.length, 1)
})

test('restocking keeps store, aisle and all recipe links even when another recipe changes', () => {
  const cake = { id: 'cake', ingredients: ['1 cup milk'], swaps: {} }
  const soup = { ...cake, id: 'soup' }
  const [item] = makeRecipe(makeRecipe([], cake), soup)
  const original = Object.freeze({ ...item, checked: true, store: 'Maxi', aisle: 'Beverages' })
  const groceries = runningLow([original], '1 L Milch')
  assert.deepEqual(groceries, [{ ...original, checked: false, manual: true }])
  assert.equal(original.checked, true)
  assert.equal(original.manual, false)
  const first = swapIngredient({ groceries, recipes: [cake, soup] }, cake, 0, 'soy milk')
  assert.deepEqual(first.groceries[0].sources, ['soup/0'])
  const second = swapIngredient(first, soup, 0, 'oat milk')
  assert.deepEqual(second.groceries[0], { ...groceries[0], sources: [] })
})

test('when several recipe quantities exist, an open line takes priority over a checked line', () => {
  const first = { ...addItem([], '1 cup milk', '', 'cake/1')[0], checked: true }
  const both = addItem([first], '2 cups milk', '', 'soup/0')
  const next = runningLow(both, 'lait')
  assert.deepEqual(next, [first, { ...both[1], manual: true }])
  assert.equal(both[1].manual, false)
})
