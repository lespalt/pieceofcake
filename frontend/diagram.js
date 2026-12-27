// Maps ingredients to cooking steps and draws the interactive recipe diagram.
import { lookup } from './ingredients.js'
import { ingredientParts } from './ingredient-display.js'
import { stepLabel } from './step-label.js'
import { t } from './i18n.js'

const fold = text => text.toLowerCase().replaceAll('œ', 'oe')
  .normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\d]+/gu, ' ').trim()

const setup = /\b(preheat|prechauff\w*|vorheizen|grease|butter and flour|line (?:a |the )?(?:pan|baking|tin|tray)|beurrer|chemiser|einfetten|auslegen)\b/
const seasonings = /\b(spices?|seasonings?|rub|epices|assaisonnement|gewurze\w*|gewurzmischung)\b/
const dry = /\b(dry ingredients|ingredients secs|trockene[n]? zutaten)\b/
const wet = /\b(wet ingredients|ingredients (?:liquides|humides)|flussige[n]? zutaten)\b/
const together = /\b(all (?:the )?ingredients|remaining ingredients|everything|tous les ingredients|le reste|alle[n]? zutaten|alles|ubrigen zutaten)\b/
const separate = /\b(separate|separately|another|second|apart|autre|separe\w*|deuxieme|separat\w*|anderen|zweiten)\b/
const join = /\b(add|stir in|fold|pour|toss|sprinkle|beat in|mix in|incorpor\w*|ajout\w*|verser|unterheben|hinzufugen|zugeben|vermengen|dazugeben)\b/
const prepare = /\b(beat|whisk|chop|slice|cut|melt|peel|dice|battre|fouetter|couper|fondre|hacher|schlagen|schneiden|schmelzen)\b/
const mix = /\b(mix|combine|whisk|beat|stir|blend|melang\w*|fouett\w*|battre|verruhren|mischen|vermischen|verquirlen)\b/

function ingredientHints(line) {
  const { name } = ingredientParts(line)
  const info = lookup(line)
  const words = [name.split(/[,(]/)[0], info.en, info.ca, info.de].map(fold).filter(Boolean)
  const key = info.en || words[0] || ''
  // Common ingredients are often referred to without their modifiers.
  for (const type of ['oil', 'salt', 'sugar', 'flour', 'butter', 'milk', 'salmon', 'pepper', 'cocoa', 'vanilla']) {
    if (key === type || key.endsWith(' ' + type) || key.startsWith(type + ' ')) {
      const term = lookup(type)
      words.push(...[term.en, term.ca, term.de].map(fold).filter(Boolean))
    }
  }
  const spice = info.aisle === 'Herbs & spices' || /starch|powder|sugar/.test(key)
  const liquid = /\b(oil|milk|water|eggs?|cream|butter|yogurt|juice|extract|vinegar|coffee)\b/.test(key)
  return {
    spice, liquid, dry: !liquid && (spice || info.aisle === 'Baking'),
    mentioned: text => words.some(word => (' ' + text + ' ').includes(' ' + word + ' ') ||
      (word.length >= 3 && (' ' + text).includes(' ' + word)))
  }
}

// Work from the saved source, so changing the display language, swapping an
// ingredient, or switching units can't change which ingredients are combined.
export function diagramPlan(ingredients, steps) {
  const texts = steps.map(step => fold(step.text))
  const start = texts.findIndex((text, i) => !setup.test(text) || steps[i].ingredientIndexes?.length)
  const top = start < 0 || !ingredients.length ? steps.length : start
  const headers = Array.from({ length: top }, (_, i) => i)
  const rows = ingredients.map((line, index) => ({ index, ...ingredientHints(line) }))
  const first = pattern => texts.findIndex((text, i) => i >= top && pattern.test(text))
  const generic = first(together)
  const season = first(seasonings)
  const powders = first(dry)
  const liquids = first(wet)
  const mapped = new Map()
  steps.forEach((step, i) => {
    for (const index of step.ingredientIndexes ?? []) if (!mapped.has(index)) mapped.set(index, i)
  })
  for (const row of rows) {
    row.at = mapped.get(row.index) ?? texts.findIndex((text, i) => i >= top && row.mentioned(text))
    if (row.at < 0 && row.spice && season >= 0) row.at = season
    if (row.at < 0 && row.dry && powders >= 0) row.at = powders
    if (row.at < 0 && row.liquid && liquids >= 0) row.at = liquids
    if (row.at < 0 && generic >= 0) row.at = generic
  }
  // With no explicit first use, retain a useful overview of the whole recipe.
  // Never invent an instruction for an ingredient missing from the method.
  const combine = texts.findIndex((s, i) => i >= top && (join.test(s) || mix.test(s)) && !separate.test(s))
  const fallback = combine < 0 ? top : combine
  let inferred = top < steps.length && rows.some(row => !mapped.has(row.index))
  for (const row of rows) if (row.at < 0) row.at = fallback
  rows.sort((a, b) => a.at - b.at || a.index - b.index)
  // Resolve each step to the ingredients in the preparations it uses.
  // For free text, keep distinct batches apart until a combining action.
  const groups = []
  let used = 0
  let order = rows.map(row => row.index)
  for (let i = top; i < steps.length; i++) {
    const previous = used
    while (used < rows.length && rows[used].at === i) used++
    const members = new Set(rows.slice(previous, used).map(row => row.index))
    const links = steps[i].inputSteps
    if (Array.isArray(links)) {
      for (const step of links) for (const index of groups[step] ?? []) members.add(index)
    }
    if (!used) {
      headers.push(i)
      continue
    }
    if (previous && (!Array.isArray(links) || !members.size)) {
      inferred = true
      const text = texts[i]
      const mentionsPrevious = rows.slice(0, previous).some(row => row.mentioned(text))
      const group = seasonings.test(text) || dry.test(text) || wet.test(text)
      const independent = used > previous && !mentionsPrevious &&
        (separate.test(text) || (!join.test(text) && (group || prepare.test(text) || !mix.test(text))))
      if (!independent) for (let j = 0; j < previous; j++) members.add(rows[j].index)
    }
    groups[i] = members
    // Keep each preparation contiguous, even if a different batch was
    // started in between. An ordinary cumulative recipe stays in first-use order.
    const first = order.findIndex(index => members.has(index))
    const tail = order.slice(first)
    order = order.slice(0, first).concat(tail.filter(j => members.has(j)), tail.filter(j => !members.has(j)))
  }

  const columns = []
  const depth = order.map(() => 0)
  groups.forEach((members, step) => {
    const from = order.findIndex(index => members.has(index))
    const until = order.findLastIndex(index => members.has(index)) + 1
    // A divided preparation can refer back to a subset of a previous group.
    const cell = { step, from, until }
    if (until - from !== members.size) {
      inferred = true
      // One rectangular action may cross an unrelated preparation. Only
      // highlight the ingredients that participate in the selected step.
      cell.ingredientIndexes = order.slice(from, until).filter(i => members.has(i))
    }
    const column = Math.max(...depth.slice(from, until))
    columns[column] ??= []
    columns[column].push(cell)
    depth.fill(column + 1, from, until)
  })
  for (const column of columns) column.sort((a, b) => a.from - b.from)
  return { headers, order, columns, inferred }
}

function node(tag, name, label) {
  const result = document.createElement(tag)
  if (name) result.className = name
  if (label) result.textContent = label
  return result
}

export function renderDiagram(source, ingredients, steps, texts, ingredientLanguage) {
  const section = document.querySelector('#diagram')
  const target = document.querySelector('#diagram-chart')
  const detail = document.querySelector('#diagram-detail')
  const scroll = document.querySelector('#diagram-scroll')
  const plan = diagramPlan(source, steps)
  section.hidden = !ingredients.length && !steps.length
  const table = node('table', 'recipe-matrix')
  const body = node('tbody')
  table.append(body)
  table.setAttribute('aria-labelledby', 'diagram-title')
  const width = plan.columns.length
  const cols = node('colgroup')
  cols.append(node('col', 'matrix-names'))
  for (let i = 0; i < width; i++) cols.append(node('col'))
  table.prepend(cols)
  table.style.setProperty('--actions', width)
  if (!width) table.classList.add('one-column')

  const instruction = t('Select an action to read the full step.', 'Sélectionnez une action pour lire l’étape.', 'Wähle eine Aktion für den ganzen Schritt.')
  const uncertain = t('Some ingredient groups are estimated.', 'Certains regroupements sont estimés.', 'Einige Zutaten wurden automatisch zugeordnet.')
  const hint = steps.length ? (plan.inferred ? uncertain + ' ' : '') + instruction : ''
  detail.textContent = hint
  detail.classList.remove('active')
  const controls = []
  const headers = new Map()
  function actionCell(cell, index, full, indexes = []) {
    const label = texts[index]
    const { action, detail: timing } = stepLabel(label)
    const button = node('button', 'matrix-action')
    button.type = 'button'
    button.setAttribute('aria-expanded', 'false')
    button.setAttribute('aria-controls', detail.id)
    button.setAttribute('aria-label', (index + 1) + '. ' + label)
    button.title = label
    button.append(node('span', 'action-number', String(index + 1)),
      node('span', 'action-title', full ? label : action))
    if (!full && timing) button.append(node('span', 'action-time', timing))
    controls.push(button)
    button.onclick = () => {
      const open = button.getAttribute('aria-expanded') !== 'true'
      for (const other of controls) other.setAttribute('aria-expanded', String(open && other === button))
      const selected = new Set(open ? indexes.filter(i => ingredients[i].name.trim()) : [])
      for (const [i, header] of headers) header.classList.toggle('matrix-highlight', selected.has(i))
      detail.classList.toggle('active', open)
      detail.textContent = open ? (index + 1) + '. ' + label : hint
      if (!open) return
      if (selected.size) {
        const summary = node('span', 'diagram-selected')
        summary.lang = ingredientLanguage
        summary.textContent = Array.from(selected, i => ingredients[i].name).join(' · ')
        detail.append(summary)
      }
      // Reveal nearby details without losing the selected action on long
      // charts or resetting the cook's horizontal position.
      const distance = detail.getBoundingClientRect().bottom - window.innerHeight
      if (distance > 0 && distance < button.getBoundingClientRect().top) {
        detail.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
    }
    cell.append(button)
  }

  for (const index of plan.headers) {
    const cell = body.insertRow().insertCell()
    cell.colSpan = width + 1
    cell.className = 'matrix-setup'
    actionCell(cell, index, true)
  }
  const rows = plan.order.map(index => {
    const tr = body.insertRow()
    const { name, amount } = ingredients[index]
    const cell = node('th')
    cell.scope = 'row'
    headers.set(index, cell)
    const line = node('div', 'ingredient-value')
    line.lang = ingredientLanguage
    line.append(node('span', 'ingredient-name', name))
    if (amount) line.append(node('span', 'ingredient-amount', amount))
    cell.append(line)
    tr.append(cell)
    return tr
  })

  for (const column of plan.columns) {
    let cursor = 0
    function fill(to) {
      if (to <= cursor) return
      const cell = rows[cursor].insertCell()
      cell.className = 'matrix-empty'
      cell.rowSpan = to - cursor
    }
    for (const { step, from, until, ingredientIndexes } of column) {
      fill(from)
      const cell = rows[from].insertCell()
      cell.rowSpan = until - from
      actionCell(cell, step, false, ingredientIndexes ?? plan.order.slice(from, until))
      cursor = until
    }
    fill(rows.length)
  }
  target.replaceChildren(table)
  scroll.scrollLeft = 0
  const arrows = section.querySelector('.diagram-arrows')
  const updateScroll = () => {
    const max = scroll.scrollWidth - scroll.clientWidth
    arrows.hidden = max < 2
    detail.classList.toggle('diagram-overflow', !arrows.hidden)
    arrows.firstElementChild.disabled = scroll.scrollLeft < 1
    arrows.lastElementChild.disabled = scroll.scrollLeft >= max - 1
  }
  arrows.firstElementChild.onclick = () => scroll.scrollBy({ left: -scroll.clientWidth * .72, behavior: 'smooth' })
  arrows.lastElementChild.onclick = () => scroll.scrollBy({ left: scroll.clientWidth * .72, behavior: 'smooth' })
  scroll.onscroll = updateScroll
  observer?.disconnect()
  observer = new ResizeObserver(updateScroll)
  observer.observe(scroll)
  updateScroll()
}

let observer
