// Parses pasted English, French and German recipes into editable drafts in the browser.
// Recognize labels without translating or converting the pasted recipe itself.
const ingredientsLabel = /(^|\s)(?:ingredient list|ingr[eé]dients?|zutaten(?:liste)?)(?=$|[\s:.;–—-])/iu
const methodLabel = /(^|\s)(?:instructions?|directions?|method|pr[eé]paration|steps|zubereitung(?:sschritte)?|anleitung|schritte|[eé]tapes)(?=$|[\s:.;–—-])/iu
const titleLabel = /^(?:(?:recipe name|recipe title|title|name|rezeptname|titel|nom de la recette|titre)(?:\s*:\s*|\s+(?:is\s+)?)|(?:recipe|recette|rezept)\s*:\s*)/iu
const bullet = /^(?:[-–—*]\s+|[•●▪◦☐▢]\s*)/u
const number = /^(?:\d{1,2}[.)]|\(\d{1,2}\))\s+/

function findLabel(text, pattern) {
  const match = pattern.exec(text)
  if (!match) return null
  const before = text.slice(0, match.index + match[1].length)
  const after = text.slice(match.index + match[0].length)
  const clear = /(?:^|[\n.!?;])\s*$/.test(before) || /^\s*:/.test(after)
  return { before: before.trim(), after: after.replace(/^[ \t]*(?:are\b|[:.;–—-])?\s*/i, ''), clear }
}

function splitIngredients(text) {
  // Keep decimal commas and notes such as “1 onion, diced” with their ingredient.
  const separator = /(?:,\s+|,?\s+(?:and|und|et)\s+)(?=[\d¼½¾⅓⅔⅛⅜⅝⅞]|(?:one|two|three|four|five|six|half)\b)/iu
  // A semicolon inside an equivalent measure belongs to the same ingredient.
  return text.split(/[\n•●▪◦☐▢]|;(?![^()\n]*\))/u).flatMap(line => line.split(separator))
    .map(line => line.trim().replace(bullet, '').replace(number, '').trim())
    .filter(Boolean)
}

function splitSteps(text) {
  // Only consecutive inline markers start a step. Keep references such as “repeat step 1”.
  let next = 1
  const marker = /(^|\s)(?:(?:step|schritt|[eé]tape)\s+(\d+)\b\s*[.):–—-]?|(\d{1,2})[.)])\s+/giu
  const parts = text.replace(marker, (match, gap, label, index, offset) => {
    if (Number(label || index) !== next || (next === 1 && offset > 0)) return match
    next++
    return '\n'
  })
  return parts.split('\n')
    .map(line => line.trim().replace(bullet, '').replace(number, '').trim())
    .filter(Boolean)
    .map(text => ({ text }))
}

// Chat responses often include preambles, a formatted recipe, and suggestions.
// Only discard the surrounding prose after locating two clear recipe sections.
const ingredientHeading = /^(?:ingredient list|liste des ingrédients|ingr[eé]dients?|zutaten(?:liste)?|what you(?:['’]ll| will) need|das brauchst du)(?=$|\s*[:(–—-]|\s+(?:for\b|pour\b|für\b|you['’]ll need))/iu
const stepHeading = /^(?:(?:cooking |step[ -]by[ -]step )?instructions?(?: de cuisson)?|directions?|method|steps?|how to (?:make|prepare|cook) it|pr[eé]paration|[eé]tapes(?: de (?:la )?préparation)?|marche à suivre|zubereitung(?:sschritte)?|anleitung|schritte|so geht['’]?s|schritt[ -]für[ -]schritt(?:[ -]anleitung)?)(?=$|\s*[:(–—-])/iu
const stepStart = /^(?:(?:step|schritt|[eé]tape)\s*\d+\b\s*[.):–—-]?|\(\d{1,2}\)|\d{1,2}[.):–—-])(?:\s+|$)/iu
const group = /^(?:for (?:the |serving|garnish)|pour (?:le |la |les |l['’]|servir|garnir)|für (?:den |die |das )|zum (?:garnieren|servieren)|(?:dry|wet) ingredients$|ingrédients (?:secs|humides)$|(?:trockene|flüssige) zutaten$)/iu
const extras = /^(?:(?:pro |chef['’]s )?tips?|notes?|variations?|storage|serving suggestions?|nutrition(?:al info(?:rmation)?)?|conseils?|astuces?|variantes?|conservation|valeurs? nutritives?|tipps?|hinweise?|variationen|aufbewahrung|nährwerte)(?:$|[:\s–—-])/iu
const farewell = /^(?:enjoy(?: your meal)?[!.]?|bon appétit\s*[!.]?|guten appetit[!.]?)$|^(?:would you (?:also )?like|do you want|want me to|let me know|I can also|if you(?:['’]d like| like| want),? I|si (?:tu veux|vous voulez),? je|souhaitez-vous|veux-tu|möchtest du|soll ich|wenn du möchtest,? kann ich|viel spaß beim)\b/iu
const metadata = /^(?:prep(?:aration)?(?: time)?|cook(?:ing)? time|total(?: time)?|serves?|servings?|yields?|makes|portions?|portionen|personen|personnes?|rendement|donne|pour \d+|temps|préparation|cuisson|für \d+|vorbereitung(?:szeit)?|kochzeit|backzeit|gesamtzeit|ergibt|\d+\s*(?:min|servings?|portions?|portionen))\b/iu

function plainLine(raw) {
  return raw.trim()
    .replace(/(\d)\uFE0F?\u20E3\s*/gu, '$1. ').replace(/🔟\s*/gu, '10. ')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0F\u200D]/gu, '')
    .replace(/^\s*(?:>\s*)*(?:#{1,6}\s*)?/, '').replace(/\s+#+$/, '')
    .replace(/^\+\s+|^[✓✔]\s*/u, '- ').replace(bullet, '').replace(/^\[[ xX]?\]\s*/, '')
    .replace(/\*\*|__|\x60/g, '').replace(/(^|[\s(])([*_])(\S[^*_]*?)\2(?=$|[\s).,:;!?])/gu, '$1$3')
    .replace(/\[([^\]]+)\]\(https?:\/\/\S+?\)(?=\s|$|[.,])/gi, '$1')
    .trim()
}

function cells(text) {
  return text.replace(/^\||\|$/g, '').split('|').map(cell => plainLine(cell))
}

// Treat a quantity/name table as an ingredient section in its own right.
// Preserve notes (including commas) and accept either column order.
function expandTables(lines) {
  const result = []
  for (let i = 0; i < lines.length; i++) {
    const row = lines[i]
    if (!row.text.includes('|') || !cells(lines[i + 1]?.text || '').every(cell => /^:?-{3,}:?$/.test(cell))) {
      result.push(row)
      continue
    }
    const header = cells(row.text)
    const name = header.findIndex(cell => /^(?:ingr[eé]dients?|zutat(?:en)?|item)$/iu.test(cell))
    const amount = header.findIndex(cell => /^(?:quantity|amount|qty\.?|quantité|menge|anzahl)$/iu.test(cell))
    const unit = header.findIndex(cell => /^(?:units?|unité|einheit)$/iu.test(cell))
    if (name < 0 || amount < 0) {
      result.push(row)
      continue
    }
    result.push({ text: 'Ingredients' })
    i++
    while (lines[i + 1]?.text.includes('|')) {
      const values = cells(lines[++i].text).map(cell => /^[-–—]$/.test(cell) ? '' : cell)
      if (!values[name]) continue
      const ingredient = [values[amount], values[unit], values[name]].filter(Boolean).join(' ')
      const notes = values.filter((value, j) => value && ![name, amount, unit].includes(j))
      result.push({ text: [ingredient, ...notes].join(', '), table: true })
    }
  }
  return result
}

function sourceLine(row, draft) {
  const { raw, text } = row
  if (!/https?:\/\//i.test(raw)) return false
  const label = /(?:^|\s)(?:sources?|recipe source|original recipe|rezeptquelle|quelle(?:n)?|originalrezept|recette originale|lien|url|link)(?=\s*[:–—-]|\s+<?https?:\/\/)/i.exec(text)
  const standalone = /^(?:<|(?:\[\d+\]:\s*)?)https?:\/\//i.test(raw)
  if (!label && !standalone && !/^\[[^\]]+\]\(https?:\/\//i.test(raw)) return false
  let address = raw.match(/https?:\/\/[^\s<>]+/i)?.[0].replace(/[.,;!*]+$/, '')
  if (/\]\(https?:\/\//i.test(raw)) address = address?.replace(/\)$/, '')
  try {
    const url = new URL(address)
    if (!url.username && !url.password && (label || !draft.source)) draft.source = url.href
  } catch { /* An invalid source should not prevent importing the recipe. */ }
  if (label) row.text = text.slice(0, label.index).trim()
  return !row.text || standalone
}

function statedYield(text) {
  const servings = text.match(/(?<![\d.,/])\d+(?:\s*(?:[-–—]|to|à|bis)\s*\d+)?\s+(?:servings?|portions?|personnes?|people|portionen|persons?|personen)\b/iu)
  if (servings) return servings[0]

  // Keep the unit of a batch intact. Dropping "cookies" would turn 12 cookies into 12 people.
  const field = text.match(/\b(serves?|servings?|portions?|portionen|personen|personnes?|yields?|makes|rendement|donne|ergibt|pour|für)\s*:?\s*(\d(?:[^|•·;()]|\([^)]*\))*)/iu)
  if (!field) return
  const value = field[2].split(/\s+(?:[-–—]\s+)?(?=(?:prep(?:aration)?|cook(?:ing)?|total|temps|préparation|cuisson|vorbereitung(?:szeit)?|kochzeit|backzeit|gesamtzeit)\b)/iu)[0]
    .trim().replace(/[.,]$/, '')
  if (/^(?:makes|donne|ergibt)$/iu.test(field[1]) && /^[\d\s–—-]+$/u.test(value)) return field[1] + ' ' + value
  return value
}

function readFacts(text, draft) {
  const amount = statedYield(text)
  const prep = text.match(/(?:prep(?:aration)?(?: time)?|préparation|vorbereitung(?:szeit)?)\s*:?\s*(\d+)\s*min/iu)
  const cook = text.match(/(?:cook(?:ing)?(?: time)?|cuisson|kochzeit|backzeit|garzeit)\s*:?\s*(\d+)\s*min/iu)
  if (!amount && !prep && !cook) return
  const facts = draft.facts ??= { yield: '', prepMinutes: null, cookMinutes: null }
  if (amount) facts.yield = amount
  if (prep) facts.prepMinutes = Number(prep[1])
  if (cook) facts.cookMinutes = Number(cook[1])
}

function readIntro(rows, draft) {
  let score = 0
  for (const { raw, text } of rows) {
    if (!text) continue
    readFacts(text, draft)
    if (metadata.test(text)) continue
    const intro = /^(?:here['’]s|here (?:is|are)|sure|of course|absolutely|certainly|enjoy|voici|bien sûr|avec plaisir|hier (?:ist|hast|kommt)|gerne?|klar|natürlich)\b/iu.test(text)
    const emphasis = raw?.match(/(?:\*\*|__)(.+?)(?:\*\*|__)/)?.[1]
    if (intro && !emphasis) continue
    const title = (intro ? plainLine(emphasis) : text).replace(titleLabel, '').replace(/\.$/, '').trim()
    const weight = titleLabel.test(text) ? 5 : /^#/.test(raw) ? 4 : emphasis === text ? 3 : intro || /[.!?:]$/.test(text) ? 1 : 2
    if (title && weight > score) {
      draft.name = title
      score = weight
    }
  }
}

function formattedSteps(rows) {
  const steps = []
  let numbered = false
  let heading = false
  for (const { raw, text } of rows) {
    let line = text
    if (stepHeading.test(line)) {
      line = line.replace(stepHeading, '').replace(/^\s*\([^)]*\)/, '').replace(/^\s*[:–—-]?\s*/, '')
    }
    if (!line || /^\[[^\]]+\]\(https?:\/\/\S+\)$/.test(raw)) continue
    if (farewell.test(line)) break
    if (extras.test(line)) {
      // An inline tip between instructions is not the end of the recipe.
      if (/:\s*\S/.test(line)) continue
      break
    }
    if (stepStart.test(line)) {
      numbered = true
      steps.push(line.replace(stepStart, ''))
    } else if (numbered || heading) {
      // Wrapped prose and nested bullets belong with their step title.
      const previous = steps.at(-1)
      const join = heading && previous && !/[.!?:]$/.test(previous) ? ': ' : ' '
      steps[steps.length - 1] = (previous + join + line).trim()
    } else steps.push(line)
    heading = line.endsWith(':') || (/^(?:#|\*\*.*\*\*$|__.*__$)/.test(raw?.replace(stepStart, '')) && !/[.!?]$/.test(line))
  }
  if (steps.length === 1 && numbered) return splitSteps('1. ' + steps[0])
  return steps.filter(Boolean).map(text => ({ text }))
}

function structuredRecipe(content) {
  if (!content.includes('\n')) return
  const draft = { name: '', ingredients: [], steps: [], source: '' }
  const lines = expandTables(content.split('\n').map(line => ({ raw: line.trim(), text: plainLine(line) })))
    .filter(row => row.text && !/^(?:[-_*–—]+|markdown)$/i.test(row.text) && !(row.raw && sourceLine(row, draft)))
  let start = lines.findIndex(row => ingredientHeading.test(row.text))
  if (start < 0) start = lines.findIndex(row => bullet.test(row.raw))
  if (start < 0) return
  let method = lines.findIndex((row, i) => i > start && stepHeading.test(row.text))
  if (method < 0) {
    // A numbered ingredient list alone is not evidence of directions.
    const listed = lines.findIndex((row, i) => i >= start && (bullet.test(row.raw) || row.table))
    method = lines.findIndex((row, i) => i > start && stepStart.test(row.text) &&
      ((listed >= 0 && i > listed) || /^(?:step|schritt|[eé]tape)\s*\d/iu.test(row.text)))
  }
  if (method < 0) return

  readIntro(lines.slice(0, start), draft)
  for (const row of lines.slice(start, method)) {
    if (row.table) {
      draft.ingredients.push(row.text)
      continue
    }
    let text = row.text
    if (ingredientHeading.test(text)) {
      readFacts(text, draft)
      text = text.replace(ingredientHeading, '').replace(/^\s*\([^)]*\)/, '').trim()
      if (!/^[:–—-]/.test(text)) continue
      text = text.slice(1).trim()
    }
    if (metadata.test(text.replace(/^\(/, ''))) {
      readFacts(text, draft)
      continue
    }
    if (!text || group.test(text) || /:$/.test(text) || extras.test(text)) continue
    draft.ingredients.push(...splitIngredients(text))
  }

  draft.steps = formattedSteps(lines.slice(method))
  return draft
}

export function parseRecipeText(text) {
  const draft = { name: '', ingredients: [], steps: [], source: '' }
  let content = (text ?? '').replace(/\r\n?/g, '\n').trim()
  const formatted = structuredRecipe(content)
  if (formatted) return formatted
  content = content.replace(/^#{1,6}[ \t]+/gm, '')
  content = content.replace(/(?:^[ \t]*|\b(?:source|quelle|lien|url|link)[ \t]*:?[ \t]*)(https?:\/\/\S+)[ \t]*$/im,
    (line, link) => {
      try {
        const url = new URL(link)
        if (url.username || url.password) return line
        draft.source = url.href
        return ''
      } catch {
        return line
      }
    }).trim()

  // Dictation may omit punctuation. Accept a pair of labels, or a clear heading on its own.
  let ingredients = findLabel(content, ingredientsLabel)
  let method = findLabel(ingredients?.after ?? content, methodLabel)
  if (!ingredients?.clear && !method) {
    ingredients = null
    method = findLabel(content, methodLabel)
  }
  if (!ingredients && !method?.clear) method = null
  let intro = ingredients?.before ?? method?.before ?? content
  let steps = method?.after ?? ''
  if (ingredients) {
    draft.ingredients = splitIngredients(method?.before ?? ingredients.after)
  } else {
    // A bulleted list followed by numbered directions often has no section labels.
    const lines = intro.split('\n').map(line => line.trim()).filter(Boolean)
    const first = lines.findIndex(line => bullet.test(line))
    const last = lines.findIndex((line, i) => i > first && number.test(line))
    if (first >= 0 && (method || last > first)) {
      if (!method) steps = lines.splice(last).join('\n')
      draft.ingredients = splitIngredients(lines.splice(first).join('\n'))
      intro = lines.join('\n')
    }
  }

  const [first, ...rest] = intro.split('\n').filter(Boolean)
  if (first && (titleLabel.test(first) || ((ingredients || method || draft.ingredients.length) && !rest.length))) {
    draft.name = first.replace(titleLabel, '').replace(/\.$/, '').trim()
    intro = rest.join('\n')
  }
  if (intro) draft.steps.push({ text: intro })
  draft.steps.push(...splitSteps(steps))
  return draft
}
