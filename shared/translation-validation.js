// Checks translation inputs and protects recipe rows and measurements in both the browser and the local API.
const nonblank = value => typeof value === 'string' && value.trim().length > 0

export function translationInputError({ language, name, ingredients, steps }) {
  if (!['en', 'fr', 'de'].includes(language) || !nonblank(name) ||
      ![ingredients, steps].every(list => Array.isArray(list) && list.every(nonblank))) {
    return 'INVALID_TRANSLATION'
  }
  const length = list => list.reduce((total, line) => total + line.length + 1, 0)
  if (name.length + length(ingredients) + length(steps) > 16000) return 'TRANSLATION_TOO_LARGE'
}

// Compare units attached to each quantity. Accept equivalent wording in the
// three supported languages, but never accept conversion to a different scale.
const units = new Map()
for (const group of [
  'g gram grams gramm gramme grammes', 'kg kilogram kilograms kilogramm kilo kilos kilogramme kilogrammes',
  'ml millilitre millilitres milliliter milliliters', 'l litre litres liter liters', 'cl centilitre centilitres centiliter centiliters',
  'dl decilitre decilitres deciliter deciliters deziliter', 'oz ounce ounces once onces unze unzen',
  'lb lbs livre livres pound pounds', 'pfund', 'cup cups tasse tasses tassen',
  'tsp tsps teaspoon teaspoons tl teeloffel teeloeffel', 'tbsp tbsps tbs tablespoon tablespoons el essloffel essloeffel',
  's sec secs second seconds seconde secondes sek sekunde sekunden', 'min mins minute minutes minuten',
  'h hr hrs hour hours heure heures std stunde stunden', 'day days jour jours tag tage tagen',
  'cm centimetre centimetres centimeter centimeters zentimeter', 'mm millimetre millimetres millimeter millimeters',
  'inch inches in po pouce pouces zoll " ″', '%'
]) {
  const [code, ...aliases] = group.split(' ')
  for (const word of [code, ...aliases]) units.set(word, code)
}

function unitAfter(suffix) {
  const text = suffix.trimStart().replace(/^-\s*/, '')
  const spoon = /^(?:c|cuill|cuilleres?)\.?\s*a\.?\s*(soupe|table|the|cafe|[stc])(?!\p{L})/u.exec(text)
  if (spoon) return /^(s|soupe|table)$/.test(spoon[1]) ? 'tbsp' : 'tsp'
  const heat = /^(?:°|º|degrees?|degres?|grad)\s*(fahrenheit|celsius|[cf])?(?!\p{L})/u.exec(text)
  if (heat) return '°' + (heat[1]?.[0] ?? '')
  const scale = /^(fahrenheit|celsius|[cf])(?!\p{L})/u.exec(text)
  if (scale) return '°' + scale[1][0]
  if (/^(?:fl\.?\s*oz|fluid ounces?|onces? liquides?)\b/.test(text)) return 'fl oz'
  const word = text.match(/^\p{L}+|^[%"″]/u)?.[0]
  return units.get(word) ?? ''
}

function measurements(line) {
  const text = line.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ß', 'ss')
    .replace(/[¼½¾⅓⅔⅛⅜⅝⅞⅙⅚]/g, fraction => ' ' + fraction.normalize('NFKC'))
    .replace(/(?<=\d)\s*[/⁄]\s*(?=\d)/g, '/').replace(/(?<=\d),(?=\d)/g, '.')
    .replace(/(?<=\d)\s*(?:[-–—]|to|bis|a)\s*(?=\d)/g, '–').replaceAll('−', '-')
  const values = text.matchAll(/[–-]?(?:\d+(?:[./]\d+)?|\.\d+)/g)
  return Array.from(values, match => match[0] + unitAfter(text.slice(match.index + match[0].length))).join('|')
}

// Keep the measurement guard identical on both hosting platforms.
export function checkedTranslation(original, translated, indexed = false) {
  function invalid() {
    throw Object.assign(new Error('Incomplete or inconsistent translation'), { code: 'TRANSLATION_MISMATCH' })
  }
  function checked(source, result) {
    if (!nonblank(result) || measurements(source) !== measurements(result)) invalid()
    return result.trim()
  }
  function list(source, result) {
    if (!Array.isArray(result) || result.length !== source.length) invalid()
    return result.map((row, i) => {
      if (indexed && row?.index !== i) invalid()
      return checked(source[i], indexed ? row.text : row)
    })
  }
  return {
    name: checked(original.name, translated?.name),
    ingredients: list(original.ingredients, translated.ingredients),
    steps: list(original.steps, translated.steps)
  }
}
