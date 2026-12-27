// Checks cookbook migration, saved preferences and grocery links after recipe changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addItem, chosen, makeRecipe, readKitchen, retainSwaps, swapIngredient, unlinkChangedLines,
} from '../frontend/model.js'

const cake = { id: 'cake', ingredients: ['1 cup milk', '2 eggs'], swaps: {} }
const porridge = { id: 'porridge', ingredients: ['1 cup milk'], swaps: {} }

test('favorites and pantry survive a reload independently of the shopping list', () => {
  const saved = readKitchen({ favorites: ['Oats', 'Fresh mint'], pantry: ['Oats', '2 L milk'] })
  const again = readKitchen(JSON.parse(JSON.stringify(saved)))
  assert.deepEqual(again.favorites, ['Oats', 'Fresh mint'])
  assert.deepEqual(again.pantry, ['Oats', '2 L milk'])
  assert.deepEqual(again.groceries, [])
})

test('shopping preferences survive another transfer and a recipe substitution', () => {
  const first = addItem([], '1 cup milk', 'Beverages', null, 'REWE')
  const groceries = makeRecipe(first, porridge)
  assert.equal(groceries[0].store, 'REWE')
  assert.equal(groceries[0].aisle, 'Beverages')
  const next = swapIngredient({ groceries, recipes: [porridge] }, porridge, 0, '1 cup oat milk')
  assert.equal(next.groceries[1].store, 'REWE')
})

test('upgrades the original cookbook and shopping list without losing user data', () => {
  const instructions = 'Beat the eggs.\n\nBake until set.'
  const data = readKitchen({
    dark: true,
    recipes: [
      { name: 'Omelette', ingredients: ['2 eggs'], instructions },
      { name: 'Tea', ingredients: [], instructions: '' },
    ],
    groceries: [{ name: 'Milk', checked: true }],
  })
  const [first, second] = data.recipes
  assert.ok(first.id && second.id && first.id !== second.id)
  assert.deepEqual(first.steps, [{ text: instructions }])
  assert.deepEqual(second.steps, [])
  assert.equal(first.name, 'Omelette')
  assert.equal(chosen(first, 0), '2 eggs')
  assert.deepEqual(first.swaps, {})
  assert.equal(data.dark, true)
  assert.equal(data.units, 'original')
  assert.deepEqual(data.groceries, [{ name: 'Milk', checked: true, manual: true, sources: [] }])
  assert.deepEqual(readKitchen(JSON.parse(JSON.stringify(data))), data)
})

test('reload preserves IDs, media, preferences, swaps and existing shopping links', () => {
  const recipe = { ...cake, swaps: { 0: '1 cup soy milk' }, photo: 'picture', steps: [{ text: 'Mix' }] }
  const saved = { recipes: [recipe], groceries: makeRecipe([], recipe), region: 'de', units: 'metric', dark: false }
  assert.deepEqual(readKitchen(saved), { ...saved, language: 'en', favorites: [], pantry: [] })
})

test('one language survives migration from split settings independently of country and units', () => {
  const old = readKitchen({ region: 'ca', units: 'cups' })
  assert.equal(old.language, 'fr')
  for (const language of ['en', 'fr', 'de']) {
    const selected = { ...old, region: 'de', units: 'metric', language }
    for (const ingredientLanguage of ['en', 'fr', 'de']) {
      assert.deepEqual(readKitchen({ ...selected, ingredientLanguage }), selected)
      assert.equal(readKitchen({ ...selected, region: 'ca', units: 'original' }).language, language)
    }
  }
})

test('making a recipe twice is idempotent and reopens only matching checked items', () => {
  const first = makeRecipe(addItem([], 'Bread'), cake)
  assert.deepEqual(makeRecipe(first, cake), first)
  const checked = first.map(item => ({ ...item, checked: true }))
  const next = makeRecipe(checked, cake)
  assert.deepEqual(next.map(item => item.checked), [true, false, false])
  assert.ok(checked.every(item => item.checked))
  assert.deepEqual(next[1].sources, ['cake/0'])
})

test('matching is insensitive to case and whitespace but respects different quantities', () => {
  const list = addItem(addItem([], ' 1 CUP  MILK ', 'Dairy'), '2 cups milk')
  const next = makeRecipe(list, porridge)
  assert.equal(next.length, 2)
  assert.equal(next[0].manual, true)
  assert.equal(next[0].aisle, 'Dairy')
  assert.deepEqual(next[0].sources, ['porridge/0'])
  assert.deepEqual(next[1].sources, [])
})

test('a swap moves one recipe link and leaves a shared checked item in place', () => {
  const groceries = makeRecipe(makeRecipe([], cake), porridge)
  groceries[0].checked = true
  const result = swapIngredient({ recipes: [cake, porridge], groceries }, cake, 0, '1 cup oat milk')
  const [milk, eggs, oat] = result.groceries
  assert.equal(milk.checked, true)
  assert.deepEqual(milk.sources, ['porridge/0'])
  assert.deepEqual(eggs, groceries[1])
  assert.equal(oat.name, '1 cup oat milk')
  assert.equal(oat.checked, false)
  assert.deepEqual(oat.sources, ['cake/0'])
  assert.equal(chosen(result.recipes[0], 0), oat.name)
  assert.equal(chosen(result.recipes[1], 0), milk.name)
  assert.deepEqual(groceries[0].sources, ['cake/0', 'porridge/0'])
  assert.equal(chosen(cake, 0), milk.name)

  const reverted = swapIngredient(result, result.recipes[0], 0, '')
  assert.deepEqual(reverted.recipes, [cake, porridge])
  assert.equal(reverted.groceries.length, 2)
  assert.deepEqual(reverted.groceries[0].sources.sort(), ['cake/0', 'porridge/0'])
})

test('manual groceries survive substitution even when the recipe was their only link', () => {
  const groceries = makeRecipe(addItem([], '1 cup milk', 'Dairy'), porridge)
  const result = swapIngredient({ recipes: [porridge], groceries }, porridge, 0, '1 cup soy milk')
  assert.deepEqual(result.groceries[0], addItem([], '1 cup milk', 'Dairy')[0])
  assert.equal(result.groceries[1].name, '1 cup soy milk')
})

test('swapping before making a recipe does not add groceries prematurely', () => {
  const result = swapIngredient({ recipes: [cake], groceries: [] }, cake, 0, '1 cup oat milk')
  assert.deepEqual(result.groceries, [])
  const list = makeRecipe([], result.recipes[0])
  assert.deepEqual(list.map(item => item.name), ['1 cup oat milk', '2 eggs'])
})

test('retains swaps by occurrence when identical lines move, dropping edited lines', () => {
  const recipe = { ingredients: ['milk', 'sugar', 'milk'], swaps: { 0: 'oat milk', 1: 'honey', 2: 'soy milk' } }
  assert.deepEqual(retainSwaps(recipe, ['salt', 'milk', 'milk', 'milk']), { 1: 'oat milk', 2: 'soy milk' })
  assert.deepEqual(retainSwaps(recipe, ['sugar', 'cream']), { 0: 'honey' })
  assert.deepEqual(retainSwaps(null, ['sugar']), {})
})

test('unlinking edited or deleted ingredients keeps the shopping snapshot and unrelated links', () => {
  const list = makeRecipe(makeRecipe([], cake), porridge)
  const next = { ...cake, ingredients: ['1 cup water', '2 eggs'] }
  const edited = unlinkChangedLines(list, cake, next)
  assert.deepEqual(edited[0].sources, ['porridge/0'])
  assert.equal(edited[0].manual, false)
  assert.deepEqual(edited[1], list[1])
  const swapped = swapIngredient({ recipes: [next, porridge], groceries: edited }, next, 0, '1 cup tea')
  assert.deepEqual(swapped.groceries, edited)

  const deleted = unlinkChangedLines(edited, next, null)
  assert.deepEqual(deleted[0], edited[0])
  assert.deepEqual(deleted[1], { ...list[1], manual: true, sources: [] })
  assert.deepEqual(unlinkChangedLines(list, null, next), list)
})
