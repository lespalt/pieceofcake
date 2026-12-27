// Parses, scales and converts measurements in ingredient lists and cooking instructions.
import { countedName } from './ingredients.js'

// Canadian measuring cups and spoons. Keep volume and mass independent.
const cup = 250
const ounce = 28.349523125
const units = new Map()
function register(names, kind, factor, system) {
  const aliases = names.split(' ')
  const unit = { kind, factor, system, code: aliases[0] }
  for (const name of aliases) units.set(name, unit)
}

register('ml millilitre millilitres milliliter milliliters', 'volume', 1, 'metric')
register('cl centilitre centilitres centiliter centiliters', 'volume', 10, 'metric')
register('dl decilitre decilitres décilitre décilitres deciliter deciliters deziliter', 'volume', 100, 'metric')
register('l litre litres liter liters', 'volume', 1000, 'metric')
register('tsp tsps teaspoon teaspoons', 'volume', 5, 'cups')
register('tbsp tbsps tbs tablespoon tablespoons', 'volume', 15, 'cups')
register('cup cups tasse tasses', 'volume', cup, 'cups')
register('tl teelöffel teeloeffel', 'volume', 5)
register('el esslöffel essloeffel eßlöffel', 'volume', 15)
register('g gram grams gramm gramme grammes', 'mass', 1, 'metric')
register('kg kilogram kilograms kilogramm kilo kilos kilogramme kilogrammes', 'mass', 1000, 'metric')
register('oz ounce ounces once onces', 'mass', ounce, 'cups')
register('lb lbs pound pounds livre livres', 'mass', ounce * 16, 'cups')

const fractions = {
  '¼': 1/4, '½': 1/2, '¾': 3/4, '⅓': 1/3, '⅔': 2/3,
  '⅛': 1/8, '⅜': 3/8, '⅝': 5/8, '⅞': 7/8, '⅙': 1/6, '⅚': 5/6,
}
const symbols = Object.keys(fractions)
// Only consume horizontal whitespace so separate ingredient lines stay separate.
const space = /[^\S\r\n]/.source
const ratio = String.raw`(?:\d+(?:${space}+|-))?\d+${space}*[/⁄]${space}*\d+`
const vulgar = String.raw`(?:\d+${space}*)?[${symbols.join('')}]`
const amount = String.raw`[-−]?(?:${ratio}|${vulgar}|\d+(?:[.,]\d+)?|[.,]\d+)`
const temperature = `(?:(?:°|degrees?|degrés?|Grad)${space}*)?(?:Celsius|Fahrenheit|C|F)`
const spoon = String.raw`(?:c|cuill|cuill[èe]res?)\.?${space}*(?:à\.?|a[.\t ])${space}*(?:soupe|table|th[ée]|caf[ée]|[sct]\.?)`
const frenchSpoon = new RegExp('^' + spoon + '$', 'iu')
const foodUnits = [...units.keys(), spoon].join('|')
const labels = foodUnits + '|' + temperature
const rangeFor = value => `(?:${space}*(?:-|–|to|bis|à)${space}*(${value}))?`
const range = rangeFor(amount)
const leading = new RegExp(
  String.raw`^(${amount})${range}(?:${space}*(${foodUnits})\.?)?(?=$|\s|\()`, 'iu',
)
const connector = String.raw`(?:${space}+(?:(?:de|du|des|of)${space}+|d['’]${space}*)?)(?=\p{L})`
const measure = new RegExp(
  String.raw`(^|[^\p{L}\p{N}_.,/⁄])(${amount})` +
  range +
  String.raw`${space}*(${labels})(?![\p{L}\p{N}_])(${connector})?`,
  'giu',
)

const ambiguousDecimal = /^[1-9]\d*[.,]\d{3}$/
function parseAmount(value) {
  if (/^[-−]/.test(value)) return -parseAmount(value.slice(1))
  const fraction = fractions[value.at(-1)]
  if (fraction) return Number(value.slice(0, -1)) + fraction
  if (/[/⁄]/.test(value)) {
    const [top, bottom] = value.split(/[/⁄]/)
    const [numerator, whole = 0] = top.trim().split(/[\s-]+/).reverse().map(Number)
    return whole + numerator / Number(bottom)
  }
  // A separator before exactly three digits could be thousands or decimals.
  if (ambiguousDecimal.test(value)) return NaN
  return Number(value.replace(',', '.'))
}

function findUnit(label) {
  if (frenchSpoon.test(label)) return units.get(/(?:soupe|table|s\.?)$/i.test(label) ? 'tbsp' : 'tsp')
  return units.get(label.toLowerCase())
}

// Common dictated quantities. Only the displayed copy is normalized.
const wordAmounts = new Map()
for (const words of [
  'one two three four five six seven eight nine ten eleven twelve',
  'un deux trois quatre cinq six sept huit neuf dix onze douze',
  'ein zwei drei vier fünf sechs sieben acht neun zehn elf zwölf'
]) words.split(' ').forEach((word, i) => wordAmounts.set(word, i + 1))
for (const article of ['a','an','une','eine','einen']) wordAmounts.set(article, 1)

export function spokenAmount(line) {
  return line.replace(/^(?:half (?:a )?|une demi[- ]|eine halbe )(?=\p{L})/iu, '½ ')
    .replace(/^\p{L}+(?=\s+\p{L})/u, word => wordAmounts.get(word.toLowerCase()) ?? word)
}

// Ingredient counts share the converter's number grammar but need no unit.
export function leadingQuantity(text) {
  const match = leading.exec(text)
  if (!match) return
  const [raw, first, last, label] = match
  const values = (last ? [first, last] : [first]).map(parseAmount)
  if (!values.every(n => Number.isFinite(n) && n >= 0)) return
  const system = label ? findUnit(label).system || 'cups' : ''
  return { raw, system, maximum: Math.max(...values) }
}

function formatAmount(value, useFractions) {
  if (useFractions) {
    const whole = Math.floor(value)
    const symbol = symbols.find(key => Math.abs(value - whole - fractions[key]) < 1e-8)
    if (symbol) return (whole || '') + symbol
  }
  // Keep exact kitchen fractions like 187.5 mL, round long repeating decimals.
  if (Number.isInteger(value * 1000)) return String(value)
  return String(Number(value.toPrecision(value >= 1000 ? 4 : 3)))
}

// Keep the author's units, including equivalent measures in parentheses.
const scalableAmount = String.raw`(?:\d{1,3}(?:${space}\d{3})+|${amount})`
const scalable = new RegExp(
  String.raw`(^|[^\p{L}\p{N}_.,/⁄])(${scalableAmount})${rangeFor(scalableAmount)}` +
  String.raw`(?:${space}*(${foodUnits}|tassen|fl\.?\s*oz|fluid ounces?)(?![\p{L}\p{N}_]))?`,
  'giu',
)
const packageNoun = /(?:cans?|tins?|bags?|bottles?|jars?|packs?|packets?|packages?|box(?:es)?|cartons?|sachets?|bo[iî]tes?|bouteilles?|sacs?|paquets?|Dosen?|Flaschen?|Packung(?:en)?|Päckchen|Beutel|Gläser|Glas)/.source
const packageBefore = new RegExp(String.raw`(?:\d\s*[x×]|\b${packageNoun}\b(?:\s+(?:of|à|de|zu|je)|[^\d,;()]*\()?)\s*$`, 'iu')
const packageAfter = new RegExp(String.raw`^\.?\s*\)?\s*(?:${packageNoun}|each|per|apiece|chacune?|par|pro|je|at a time|pieces?|portions?|bowls?|pans?|pots?|Topf|Schüssel|moules?)\b`, 'iu')
const nonCount = /^\s*(?:[%°º×"″]|(?:cm|mm|inches|inch|in|pouces?|Zoll|degrees?|degrés?|grad|[CF]|seconds?|minutes?|hours?|days?|secs?|mins?|hrs?|heures?|jours?|secondes?|Sekunden?|Minuten?|Stunden?|Tage?|[sh]|Sek|Std|steps?|étapes?|Schritte?)\b)/iu

function scaledLabel(label, maximum) {
  if (/^Tassen?$/.test(label)) return maximum > 1 ? 'Tassen' : 'Tasse'
  return label.replace(/\b(cup|teaspoon|tablespoon|ounce|pound|gram|kilogram|litre|liter|tasse|cuill[èe]re|gramme|livre)s?\b/iu,
    (_, name) => name + (maximum > 1 ? 's' : ''))
}

// A count in prose must match the entire ingredient including its amount.
// "Beat 2 eggs" matches "Eggs — 2", but "2 egg whites" and "1 egg" do not.
function countedIngredient(line) {
  let text = spokenAmount(line.trim())
  if (!leadingQuantity(text)) {
    text = text.replace(/^(.+?)(?:\s*—\s*|\s[-–]\s)(.+)$/u, '$2 $1')
  }
  const quantity = leadingQuantity(text)
  if (quantity && !quantity.system && /\p{L}/u.test(text.slice(quantity.raw.length))) {
    return text.toLowerCase()
  }
}

function scaleQuantities(text, factor, isIngredient, ingredients = []) {
  if (factor === 1 || !Number.isFinite(factor) || factor <= 0) return text
  if (isIngredient) text = spokenAmount(text)
  const counts = ingredients.map(countedIngredient).filter(Boolean)
  let output = '', cursor = 0
  for (const found of text.matchAll(scalable)) {
    const [match, prefix, first, last, label = ''] = found
    const start = found.index + prefix.length
    const end = found.index + match.length
    const before = text.slice(0, start)
    const after = text.slice(end)
    let counted
    if (label) {
      // The number of packages changes, the size of one package stays fixed.
      if (packageBefore.test(before) || packageAfter.test(after)) continue
    } else {
      if (isIngredient) {
        if (!/(?:^|—|\s[-–])\s*$/u.test(before)) continue
      } else {
        if (!counts.length) continue
        const rest = text.slice(start).toLowerCase()
        counted = counts.find(line => rest.startsWith(line) && !/^[\p{L}\p{N}_-]/u.test(rest.slice(line.length)))
        if (!counted) continue
      }
      // "2 × 400 g" is a package count. "8 × 8 inches" is a dimension.
      const multiple = after.match(/^\s*[x×]\s*(?=\d)/iu)
      if (multiple) {
        if (!leadingQuantity(after.slice(multiple[0].length))?.system) continue
      } else if (!/^(?:$|\s|\()/.test(after) || nonCount.test(after)) continue
    }

    const values = (last ? [first, last] : [first]).map(value =>
      parseAmount(value.replace(/\s(?=\d{3}(?:\s|$))/g, '')) * factor)
    if (!values.every(n => Number.isFinite(n) && n >= 0)) continue
    const body = match.slice(prefix.length, match.length - label.length)
    const raw = body.trimEnd()
    const useFractions = !label || findUnit(label)?.system !== 'metric'
    const numbers = values.map(value => {
      let number = formatAmount(value, useFractions)
      // Avoid producing ambiguous thousands such as "1.125 kg" that the
      // ingredient reader would reject on the next unit/language switch.
      if (ambiguousDecimal.test(number)) number = formatAmount(value, true)
      if (ambiguousDecimal.test(number)) number += '0'
      return raw.includes(',') ? number.replace('.', ',') : number
    })
    const separator = last ? raw.slice(first.length, -last.length) : ''
    const maximum = Math.max(...values)
    output += text.slice(cursor, start) + numbers.join(separator) + body.slice(raw.length) + scaledLabel(label, maximum)
    cursor = end
    if (counted) {
      const suffix = text.slice(end, start + counted.length)
      const name = suffix.trimStart()
      const adjusted = countedName(name, maximum)
      if (adjusted !== name) {
        output += suffix.slice(0, suffix.length - name.length) + adjusted
        cursor += suffix.length
      }
    }
  }
  return output + text.slice(cursor)
}

export function scaleIngredient(line, factor) {
  return scaleQuantities(line, factor, true)
}

// Directions often contain unrelated numbers such as timer settings and
// oven temperatures. Only change food measures and known ingredient counts.
export function scaleInstruction(text, factor, ingredients = []) {
  return scaleQuantities(text, factor, false, ingredients)
}

function volumeUnit(ml) {
  if (ml >= 62.5 || ml === 31.25) return [cup, 'cup']
  if (ml >= 15 && ml % 7.5 === 0) return [15, 'tbsp']
  return [5, 'tsp']
}

function formatTemperature(values, label, system) {
  // A bare "1 c" in an ingredient list is ambiguous.
  if (label.length === 1 && values.some(value => Math.abs(value) < 10)) return
  const fromCelsius = /(?:c|celsius)$/i.test(label)
  if (fromCelsius === (system === 'metric')) return
  const convert = fromCelsius ? n => n * 9/5 + 32 : n => (n - 32) * 5/9
  return values.map(n => Math.round(convert(n))).join('–') + (fromCelsius ? '°F' : '°C')
}

const symbolsByCode = { ml: 'mL', dl: 'dL', cl: 'cL', l: 'L', el: 'tbsp', tl: 'tsp' }
function unitLabel(code, quantity, region, germanLabels) {
  const name = symbolsByCode[code] || code
  if (germanLabels && name === 'tsp') return 'TL'
  if (germanLabels && name === 'tbsp') return 'EL'
  if (name === 'cup') {
    if (germanLabels) return quantity > 1 ? 'Tassen' : 'Tasse'
    if (region === 'ca') return quantity >= 2 ? 'tasses' : 'tasse'
    return quantity > 1 ? 'cups' : 'cup'
  }
  if (region === 'ca' && name === 'tsp') return 'c. à thé'
  if (region === 'ca' && name === 'tbsp') return 'c. à soupe'
  return name
}

function ingredientConnector(region, original, following) {
  if (!region || !original || /^(?:and|or|et|ou|und|oder|puis|pour|dans|sur|au|aux|à)(?!\p{L})/iu.test(following)) return original
  if (region !== 'ca') return ' '
  const elide = /^(?:[aàâæeéèêëiîïoôœuùûü]|huile|herbe)/i.test(following)
  return elide ? ' d’' : ' de '
}

// Pass the original quantities to avoid accumulating rounding errors on toggles.
// The optional region is for ingredient lines, after ingredient name localization.
export function convertUnits(text, system, region, { prose = false } = {}) {
  const germanLabels = prose && region === 'de'
  const convert = system === 'metric' || system === 'cups'
  if (!convert && !(region && system === 'original')) return text
  return text.replace(measure, (match, prefix, first, last, label, join = '', offset) => {
    // A German Tasse has no fixed capacity. French Canadian recipes use a 250 mL tasse.
    if (label === 'Tasse' && !join.trim()) return match
    const unit = findUnit(label)
    if (!region && unit?.system === system) return match
    const amounts = (last ? [first, last] : [first]).map(parseAmount)
    if (!amounts.every(Number.isFinite)) return match
    if (!unit) {
      const converted = convert && formatTemperature(amounts, label, system)
      return converted ? prefix + converted + join : match
    }
    if (amounts.some(n => n < 0)) return match
    const connector = prose ? join : ingredientConnector(region, join, text.slice(offset + match.length))
    if (!convert || unit.system === system) {
      const raw = match.slice(prefix.length, -(label.length + join.length)).trimEnd()
      const suffix = region === 'de' && !unit.system && !germanLabels
        ? label : unitLabel(unit.code, Math.max(...amounts), region, germanLabels)
      return prefix + raw + ' ' + suffix + connector
    }
    const values = amounts.map(n => n * unit.factor)
    const volume = unit.kind === 'volume'
    const [scale, suffix] = system === 'metric'
      ? [1, volume ? 'mL' : 'g']
      : volume ? volumeUnit(Math.max(...values)) : [ounce, 'oz']
    const display = values.map(n => {
      const number = formatAmount(n / scale, system === 'cups')
      return region === 'ca' || germanLabels ? number.replace('.', ',') : number
    })
    const localized = unitLabel(suffix, Math.max(...values) / scale, region, germanLabels)
    return prefix + display.join('–') + ' ' + localized + connector
  })
}
