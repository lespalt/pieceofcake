// Separates ingredient names from amounts and formats them in the chosen language and units.
import { localize } from './ingredients.js'
import { convertUnits, leadingQuantity, spokenAmount } from './units.js'

// Counted items and package sizes have no fixed weight or volume.
const counts = new Map()
for (const [en, fr, de] of [
  ['shot/shots', 'mesure/mesures', 'Shot/Shots'],
  ['can/cans', 'boîte/boîtes', 'Dose/Dosen'],
  ['bunch/bunches', 'botte/bottes', 'Bund'],
  ['pinch/pinches', 'pincée/pincées', 'Prise/Prisen'],
  ['slice/slices', 'tranche/tranches', 'Scheibe/Scheiben'],
  ['piece/pieces', 'morceau/morceaux', 'Stück'],
  ['packet/packets', 'sachet/sachets', 'Päckchen'],
  ['bag/bags', 'sac/sacs', 'Beutel'],
  ['bottle/bottles', 'bouteille/bouteilles', 'Flasche/Flaschen'],
  ['cup/cups', 'tasse/tasses', 'Tasse/Tassen'],
  ['large', 'gros', 'groß'],
  ['medium', 'moyen/moyens', 'mittel'],
  ['small', 'petit/petits', 'klein'],
]) {
  const labels = { en, fr, de }
  for (const word of [en, fr, de].join('/').split('/')) counts.set(word.toLowerCase(), labels)
}

function readAmount(line) {
  const main = leadingQuantity(line)
  if (!main) return
  let raw = main.raw
  if (!main.system) {
    const tag = line.slice(raw.length).match(/^\s+(\p{L}+)(?=$|\s|\()/u)
    if (tag) {
      main.labels = counts.get(tag[1].toLowerCase())
      if (main.labels) raw += tag[0]
    }
  }

  // Only fully measured alternatives belong with the amount. A parenthesis
  // containing a preparation note or another ingredient stays with the name.
  const group = line.slice(raw.length).match(/^\s*\(([^()]+)\)/)
  if (group) {
    const parts = group[1].trim().split(/\s*;\s*/)
    const others = parts.map(leadingQuantity)
    if (others.every((part, i) => part?.system && part.raw === parts[i])) {
      return { raw: raw + group[0], main, others }
    }
  }
  return { raw, main, others: [] }
}

// Normalize only a complete right-hand amount. Preserve free text, partially
// typed fields and legacy amount-first lines for lookup and substitution.
export function ingredientInput(line) {
  const text = line.trim()
  const dash = text.lastIndexOf('—')
  const separator = dash >= 0 ? dash : text.search(/\s[-–]\s/u) + 1
  if (separator <= 0 || leadingQuantity(text)) return line
  const name = text.slice(0, separator).trimEnd()
  const amount = text.slice(separator + 1).trimStart()
  return readAmount(amount)?.raw === amount ? amount + ' ' + name : line
}

const connector = /^(?:of\s+|de\s+l['’]|de(?:\s+la)?\s+|du\s+|des\s+|d['’])\s*(?=\p{L})/iu

function displayNotes(name, language, units) {
  const or = { en: 'or', fr: 'ou', de: 'oder' }[language]
  const see = { en: 'see note', fr: 'voir note', de: 'siehe Hinweis' }[language]
  return name
    .replace(/\((?:see note|voir (?:la )?note|siehe Hinweis)(\s+\d+)?\)/giu,
      (_, number = '') => '(' + see + number + ')')
    .replace(/\((?:or|ou|oder)\s+([^()]+)\)/giu,
      (_, other) => '(' + or + ' ' + ingredientLabel(other, language, units) + ')')
}

export function ingredientParts(line, language = 'original', units = 'original') {
  const region = language === 'fr' ? 'ca' : language
  const raw = ingredientInput(line).trim()
  const text = localize(language === 'original' ? raw : spokenAmount(raw), region)
  const quantity = readAmount(text)
  const rest = quantity && text.slice(quantity.raw.length).trim()
  const name = rest ? rest.replace(connector, '') : text
  if (language === 'original') return { name, amount: rest ? quantity.raw : '' }

  const convert = (value, system) => convertUnits(value, system, region, { prose: true })
  let amount = ''
  if (rest) {
    const { main, others } = quantity
    // Trust explicit equivalents, particularly where a recipe gives the
    // ingredient's actual weight for a cup. Keep all the author's amounts.
    const measures = [main, ...others]
    if (main.system && others.length === 1 && others[0].system === units && main.system !== units) {
      measures.reverse()
    }
    const [first, ...alternates] = measures.map(part => {
      const raw = part.raw.replace(/\.$/, '').replace(/(?<=\d)[.,](?=\d)/g, language === 'en' ? '.' : ',')
      if (!part.labels) return convert(raw, others.length ? 'original' : units)
      const [single, plural = single] = part.labels[language].split('/')
      return raw + ' ' + (part.maximum > 1 ? plural : single)
    })
    amount = first + (alternates.length ? ' (' + alternates.join('; ') + ')' : '')
  }
  const translated = displayNotes(convert(name, units), language, units)
  return { name: translated.charAt(0).toUpperCase() + translated.slice(1), amount }
}

export function ingredientLabel(line, language = 'original', units = 'original') {
  const { name, amount } = ingredientParts(line, language, units)
  return amount ? name + ' — ' + amount : name
}
