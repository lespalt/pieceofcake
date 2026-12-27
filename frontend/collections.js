// Matches saved ingredients across languages and adds pantry items that are running low to groceries.
import { ingredientParts } from './ingredient-display.js'
import { lookup, substitute } from './ingredients.js'
import { addItem } from './model.js'
import { leadingQuantity } from './units.js'

// Use the same multilingual parsing as the recipe view, without changing the
// line saved by the cook. Keep modifiers like "lactose-free" and brand names.
export function collectionKey(line) {
  const { name, amount } = ingredientParts(line, 'en')
  let text = name.normalize('NFC').toLowerCase().replace(/\s+/g, ' ')
    .replace(/\s*\(see note(?: \d+)?\)/g, '').trim()

  // Shoppers also write "milk 1 L". A bare number may be a product grade.
  const tail = text.match(/^(.+?) (\p{N}.*)$/u)
  if (tail) {
    const quantity = leadingQuantity(tail[2])
    if (quantity?.system && quantity.raw === tail[2]) text = tail[1]
  }
  const { en, aisle } = lookup(text)
  const product = en ? substitute(text, en).toLowerCase() : text
  // Keep canned produce and seafood distinct from their fresh counterparts.
  if (/\bcans?\b/.test(amount) && ['Produce', 'Meat & seafood'].includes(aisle)) {
    return product === 'tomato' ? 'canned tomatoes' : 'canned ' + product
  }
  return product
}

export function hasItem(lines, line) {
  const key = collectionKey(line)
  return !!key && lines.some(entry => collectionKey(entry) === key)
}

export function toggleItem(lines, line) {
  const key = collectionKey(line)
  if (!key) return lines.slice()
  const next = lines.filter(entry => collectionKey(entry) !== key)
  if (next.length === lines.length) next.push(line.trim())
  return next
}

export function runningLow(groceries, line) {
  const key = collectionKey(line)
  if (!key) return groceries.slice()
  const matches = groceries.filter(item => collectionKey(item.name) === key)
  const match = matches.find(item => !item.checked) ?? matches[0]
  if (!match) return addItem(groceries, line.trim())

  // Keep the existing quantity, store and recipe links. A manual restock
  // should still be there if the cook later swaps that recipe ingredient.
  return groceries.map(item => item === match ? { ...item, checked: false, manual: true } : item)
}
