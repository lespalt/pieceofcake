// Loads cookbook data and keeps grocery items linked to scaled ingredients and substitutions.
import { scaleIngredient } from './units.js'

export function newId() {
  return crypto.getRandomValues(new Uint32Array(3)).join('-')
}

// Upgrade the first release's single instruction field without losing line breaks.
export function readKitchen(saved = {}) {
  const recipes = saved.recipes ?? []
  const groceries = saved.groceries ?? []
  // Use the former country pairing only to initialize older cookbooks.
  const region = saved.region === 'de' ? 'de' : 'ca'
  const languages = ['en', 'fr', 'de']
  const savedLines = value => Array.isArray(value) ? value.filter(line => typeof line === 'string' && line.trim()) : []
  return {
    dark: !!saved.dark,
    region,
    language: languages.includes(saved.language) ? saved.language : region === 'de' ? 'en' : 'fr',
    units: ['metric', 'cups'].includes(saved.units) ? saved.units : 'original',
    favorites: savedLines(saved.favorites),
    pantry: savedLines(saved.pantry),
    recipes: recipes.map(({ instructions, ...recipe }) => ({
      id: newId(), swaps: {}, ...recipe,
      steps: recipe.steps ?? (instructions ? [{ text: instructions }] : [])
    })),
    groceries: groceries.map(item => ({ manual: true, sources: [], ...item }))
  }
}

export function chosen(recipe, index) {
  return recipe.swaps[index] || recipe.ingredients[index]
}

export function retainSwaps(recipe, ingredients) {
  const swaps = {}
  if (!recipe) return swaps
  const indices = new Set()
  ingredients.forEach((name, i) => {
    const index = recipe.ingredients.findIndex((line, j) => line === name && !indices.has(j))
    if (index >= 0) {
      indices.add(index)
      if (recipe.swaps[index]) swaps[i] = recipe.swaps[index]
    }
  })
  return swaps
}

function key(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

// Reuse matching lines without adding together quantities that might have different units.
export function addItem(list, name, aisle = '', source = null, store = '') {
  const old = list.find(entry => key(entry.name) === key(name))
  const sources = new Set(old?.sources)
  if (source) sources.add(source)
  const item = {
    ...old, name, checked: false, aisle: aisle || old?.aisle || '',
    manual: !source || !!old?.manual, sources: [...sources]
  }
  if (store) item.store = store
  return old ? list.map(row => row === old ? item : row) : [...list, item]
}

// Unscaled links keep their original format. Each grocery snapshot carries its
// own factor so swaps and translations still work after closing the recipe.
export function grocerySource(recipe, index, factor = 1) {
  return recipe.id + '/' + index + (factor === 1 ? '' : '/' + factor)
}

export function sourceParts(source) {
  const [id, index, scale] = source.split('/')
  const factor = Number(scale)
  return { id, index, factor: Number.isFinite(factor) && factor > 0 ? factor : 1 }
}

function withoutSource(list, source) {
  return list.flatMap(item => {
    if (!item.sources.includes(source)) return [item]
    const sources = item.sources.filter(id => id !== source)
    return sources.length || item.manual ? [{ ...item, sources }] : []
  })
}

export function makeRecipe(list, recipe, factor = 1) {
  const previous = new Map()
  for (const row of list) {
    for (const source of row.sources) {
      const { id, index } = sourceParts(source)
      if (id === recipe.id) previous.set(Number(index), { row, source })
    }
  }
  return recipe.ingredients.reduce((items, _, index) => {
    const name = scaleIngredient(chosen(recipe, index), factor)
    const source = grocerySource(recipe, index, factor)
    const old = previous.get(index)
    if (old && old.source !== source) {
      items = withoutSource(items, old.source)
      if (!items.some(item => key(item.name) === key(name))) {
        return addItem(items, name, old.row.aisle, source, old.row.store)
      }
    }
    return addItem(items, name, '', source)
  }, list)
}

// A shopping list is a snapshot. Swap only the linked line, leaving manually
// entered items and lines needed by other recipes in place.
export function swapIngredient(data, recipe, index, replacement) {
  const swaps = { ...recipe.swaps }
  if (replacement) swaps[index] = replacement
  else delete swaps[index]
  const next = { ...recipe, swaps }
  const base = grocerySource(recipe, index)
  let groceries = data.groceries
  const matches = source => source === base || source.startsWith(base + '/')
  const old = groceries.find(item => item.sources.some(matches))
  if (old) {
    const source = old.sources.find(matches)
    const name = scaleIngredient(chosen(next, index), sourceParts(source).factor)
    groceries = addItem(withoutSource(groceries, source), name, '', source, old.store)
  }
  return { recipes: data.recipes.map(entry => entry === recipe ? next : entry), groceries }
}

// Manual edits to recipe ingredients shouldn't point substitutions at unrelated groceries.
export function unlinkChangedLines(list, before, after) {
  if (!before) return list
  return list.map(item => {
    const sources = item.sources.filter(source => {
      const [id, index] = source.split('/')
      return id !== before.id || before.ingredients[index] === after?.ingredients[index]
    })
    return { ...item, sources, manual: item.manual || !sources.length }
  })
}
