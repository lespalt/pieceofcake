// Applies language and region preferences to interface text, aisle names and serving labels.
import { germanLabel } from './german.js'

let current = 'de'
let ui = 'en'
export const region = () => current
export const language = () => ui
export function t(english, french, german) {
  if (ui === 'fr') return french ?? english
  if (ui === 'de') return german ?? germanLabel(english)
  return english
}

// Defaults for cookbooks saved before language choices were independent.
export const directionLanguage = country => country === 'ca' ? 'fr' : 'en'

// Keep custom yields like "12 muffins" intact when switching languages.
export function yieldLabel(value = '') {
  if (!/[a-z]/i.test(value)) return value
  const match = value.match(/^(?:(?:serves?|pour|für)\s+)?(\d+(?:\s*[-–]\s*\d+)?)(?:\s+(?:servings?|portions?|portionen|people|personnes?|person(?:en)?))?$/i)
  if (!match) return value
  const unit = match[1] === '1' ? t('serving', 'portion', 'Portion') : t('servings', 'portions', 'Portionen')
  return match[1] + ' ' + unit
}

const frenchAisles = {
  Produce: 'Fruits et légumes',
  Bakery: 'Boulangerie',
  'Meat & seafood': 'Viandes et fruits de mer',
  'Dairy & eggs': 'Produits laitiers et œufs',
  Deli: 'Charcuterie',
  Pantry: 'Garde-manger',
  Baking: 'Pâtisserie',
  'Herbs & spices': 'Herbes et épices',
  Frozen: 'Surgelés',
  Snacks: 'Collations',
  Beverages: 'Boissons',
  Household: 'Articles ménagers',
  Other: 'Autres'
}
export const aisleLabel = aisle => t(aisle, frenchAisles[aisle] || aisle)

let labels
function collectLabels(root) {
  const result = []
  for (const element of root.querySelectorAll('[data-fr], [data-de]')) {
    const node = Array.from(element.childNodes).find(n => n.nodeType === 3 && n.data.trim())
    if (!node) continue
    const original = node.data
    const english = original.trim()
    result.push(() => {
      node.data = original.replace(english, () => t(english, element.dataset.fr, element.dataset.de))
    })
  }
  for (const attr of ['aria-label', 'title', 'placeholder']) {
    for (const element of root.querySelectorAll('[data-fr-' + attr + '], [data-de-' + attr + ']')) {
      const english = element.getAttribute(attr)
      const french = element.getAttribute('data-fr-' + attr)
      const german = element.getAttribute('data-de-' + attr)
      result.push(() => element.setAttribute(attr, t(english, french, german)))
    }
  }
  for (const template of root.querySelectorAll('template')) result.push(...collectLabels(template.content))
  return result
}

export function setPreferences({ region: country, language: locale }) {
  const previous = ui
  current = country === 'ca' ? 'ca' : 'de'
  ui = ['en', 'fr', 'de'].includes(locale) ? locale : directionLanguage(current)
  if (typeof document === 'undefined' || (labels && ui === previous)) return
  document.documentElement.lang = ui === 'fr' ? 'fr-CA' : ui
  labels ??= collectLabels(document)
  for (const update of labels) update()
}

export function setRegion(country) {
  setPreferences({ region: country })
}
