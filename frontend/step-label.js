// Extracts cooking actions, temperatures and durations for compact recipe diagram labels.
// Match cooking verbs anywhere in a sentence. German recipes often put them last.
const actions = new Set((
  'melt mix fold bake whisk beat stir combine blend preheat heat cook roast broil grill fry air-fry stir-fry sauté saute boil simmer steam sear poach ' +
  'knead proof rise roll cut slice chop dice mince peel grate mash crush season toss coat marinate pour drain rinse check ' +
  'spread layer brush shape scoop divide chill refrigerate freeze cool rest serve toast brown caramelize strain sift shake sprinkle garnish grease ' +
  'fondre mélanger incorporer cuire fouetter battre remuer combiner préchauffer chauffer rôtir griller frire sauter bouillir mijoter ' +
  'saisir pocher pétrir étaler couper trancher hacher émincer peler râper écraser assaisonner mariner verser égoutter rincer ' +
  'badigeonner façonner diviser réserver réfrigérer congeler refroidir servir dorer tamiser saupoudrer garnir enfourner ajouter vérifier ' +
  'schmelzen mischen vermischen verrühren umrühren rühren einrühren schlagen verquirlen unterheben vermengen vorheizen erhitzen ' +
  'kochen garen grillen backen braten anbraten dünsten köcheln kneten ausrollen schneiden würfeln hacken schälen reiben pürieren ' +
  'würzen marinieren abgießen waschen bestreichen formen teilen kühlen einfrieren abkühlen servieren rösten sieben prüfen wenden'
).split(' '))
const phrases = new Set([
  'fold in', 'stir in', 'mix in', 'whisk in', 'beat in', 'air fry', 'set aside', 'roll out',
  'faire fondre', 'faites fondre', 'faire revenir', 'faites revenir', 'faire cuire', 'faites cuire',
  'cuire au four', 'porter à ébullition', 'portez à ébullition', 'laisser reposer', 'laissez reposer',
  'würfel schneiden', 'scheiben schneiden', 'gehen lassen', 'ruhen lassen', 'kalt stellen'
])

function actionLabel(text) {
  const words = text.toLowerCase().match(/\p{L}+(?:-\p{L}+)*/gu) ?? []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (word === 'brown' && /^(?:golden|light|dark|until|is|are|be)$/.test(words[i - 1])) continue
    if (word === 'heat' && /^(?:low|medium|high|medium-high|medium-low|the)$/.test(words[i - 1])) continue
    if (word === 'cream' && i === 0) return word
    for (const length of [3, 2]) {
      const phrase = words.slice(i, i + length).join(' ')
      if (phrases.has(phrase)) return phrase
    }
    // Match both French infinitives and imperatives, retaining the original form.
    if (actions.has(word) || actions.has(word.replace(/ez$/, 'er'))) return word
  }
  const clipped = words.slice(0, 3).join(' ')
  return clipped.length > 22 ? clipped.slice(0, 21).trimEnd() + '…' : clipped
}

const value = /[-−]?(?:(?:\d+\s+)?\d+\/\d+|(?:\d+\s*)?[¼½¾⅓⅔]|\d+(?:[.,]\d+)?)/.source
const range = '(?:^|[^\\p{L}\\d])(?<first>' + value + ')(?:\\s*(?:to|bis|à|[-–—])\\s*(?<last>' + value + '))?\\s*'
const heat = new RegExp(range + /(?:(?:°|º|degrees?|degrés?|grad)\s*(?<scale>fahrenheit|celsius|[fc])?|(?<bare>fahrenheit|celsius|[fc]))(?!\p{L})/.source, 'giu')
const time = new RegExp(range + /(?<unit>minutes?|minuten?|mins?|hours?|heures?|hrs?|h|stunden?|std|seconds?|secondes?|secs?|sekunden?|sek|s)(?!\p{L})/.source, 'iu')

function amount({ first, last }) {
  return last ? first + '–' + last : first
}

function temperature(text) {
  for (const match of text.matchAll(heat)) {
    const groups = match.groups
    // “1 c” could be a cup. Never infer a scale from a bare degree mark.
    if (groups.bare?.length === 1 && !/^\d{2,}/.test(groups.first)) continue
    const unit = (groups.scale || groups.bare || '').charAt(0).toUpperCase()
    const result = amount(groups) + '°' + unit
    // Keep an author's parenthetical equivalent when both scales are shown.
    const alternate = text.slice(match.index + match[0].length).match(/^\s*\(\s*(\d+(?:[.,]\d+)?)\s*°\s*([CF])\s*\)/i)
    if (alternate && unit && alternate[2].toUpperCase() !== unit) {
      return result + ' (' + alternate[1] + '°' + alternate[2].toUpperCase() + ')'
    }
    return result
  }
  return ''
}

function duration(text) {
  const match = time.exec(text)
  if (!match) return ''
  const unit = /^(h|st)/i.test(match.groups.unit) ? 'h' : /^m/i.test(match.groups.unit) ? 'min' : 's'
  let label = amount(match.groups) + ' ' + unit
  if (unit === 'h') {
    const rest = text.slice(match.index + match[0].length)
    const minutes = /^\s*(\d{1,2})\s*min/iu.exec(rest)
    if (minutes) label += ' ' + minutes[1] + ' min'
  }
  return label
}

export function stepLabel(text) {
  // A later optional cooking time isn't the duration of a doneness check.
  const label = actionLabel(text)
  const action = label.charAt(0).toUpperCase() + label.slice(1)
  const checking = /^(?:check|prüfen|vérifie[rz])$/.test(label)
  const detail = [temperature(text), !checking && duration(text)].filter(Boolean).join(' · ')
  return { action, detail }
}
