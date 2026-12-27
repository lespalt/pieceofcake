// Loads and displays visits, AI usage and cookbook totals for administrators.
import { t } from './i18n.js'
import { activity, modes, summarizeStats } from './activity.js'
import { account } from './session.js'

function node(tag, name, text) {
  const el = document.createElement(tag)
  if (name) el.className = name
  if (text !== undefined) el.textContent = text
  return el
}

const locale = () => document.documentElement.lang
const format = value => value.toLocaleString(locale(), { maximumFractionDigits: 1 })
const dayLabel = (iso, year = false) => new Date(iso).toLocaleDateString(locale(), {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: year ? 'numeric' : undefined
})
const viewsLabel = () => t('Page views', 'Pages vues', 'Seitenaufrufe')
const visitsLabel = () => t('Visits', 'Visites', 'Besuche')
const aiLabel = () => t('AI requests', 'Requêtes IA', 'KI-Anfragen')
const hint = text => node('p', 'stats-hint', text)

function quantities(entries) {
  const list = node('dl', 'stats-counts')
  for (const [label, value] of entries) {
    const pair = node('div')
    pair.append(node('dt', '', label), node('dd', '', format(value)))
    list.append(pair)
  }
  return list
}

function overview(totals) {
  const { visits, views, ai, daily, loads, reloads } = totals
  const count = ai.ok + ai.failed
  const summary = quantities([[visitsLabel(), visits], [viewsLabel(), views], [aiLabel(), count]])
  summary.classList.add('stats-totals')
  const notes = [
    t('Active days', 'Jours actifs', 'Aktive Tage') + ' · ' + format(daily.filter(day => day.views).length),
    t('Reloads', 'Actualisations', 'Neu geladen') + ' · ' + format(reloads),
    count ? t('Success', 'Réussite', 'Erfolgreich') + ' · ' + format(100 * ai.ok / count) + '%' :
      t('No requests', 'Aucune requête', 'Keine Anfragen')
  ]
  for (const [i, pair] of Array.from(summary.children).entries()) pair.querySelector('dd').append(node('small', '', notes[i]))
  const panels = node('div', 'stats-panels')
  const traffic = node('div')
  traffic.append(node('h3', '', t('Views by page', 'Vues par page', 'Aufrufe je Seite')))
  const names = {
    recipes: t('Recipes', 'Recettes'), recipe: t('Recipe details', 'Détails des recettes', 'Rezeptdetails'),
    groceries: t('Grocery list', 'Épicerie'), ingredients: t('Ingredients', 'Ingrédients'),
    favorites: t('Favorites', 'Favoris', 'Favoriten'), pantry: t('Pantry', 'Garde-manger', 'Vorrat')
  }
  for (const [page, value] of Object.entries(totals.pages).sort((a, b) => b[1] - a[1])) {
    const row = node('div', 'stats-bar')
    const track = node('span', 'stats-track')
    const bar = node('span')
    bar.style.width = (views ? 100 * value / views : 0) + '%'
    track.append(bar)
    row.append(node('span', '', names[page]), track, node('strong', '', format(value)))
    traffic.append(row)
  }
  const activity = node('div')
  activity.append(node('h3', '', t('Site activity', 'Activité du site', 'Seitenaktivität')), quantities([
    [t('Site loads', 'Chargements', 'Ladevorgänge'), loads],
    [t('Opens', 'Ouvertures', 'Geöffnet'), loads - reloads],
    [t('Reloads', 'Actualisations', 'Neu geladen'), reloads],
    [t('In-app navigation', 'Navigation interne', 'Interne Aufrufe'), views - loads]
  ]), hint(t('A visit starts on the first page view or after a 30-minute gap between views in the same browser.',
    'Une visite débute à la première page vue ou après 30 minutes sans nouvelle page dans le même navigateur.',
    'Ein Besuch beginnt beim ersten Seitenaufruf oder nach 30 Minuten ohne Seitenaufruf im selben Browser.')))
  panels.append(traffic, activity)
  return [summary, panels]
}

function table(title, headings, rows) {
  const el = node('table', 'stats-table')
  el.setAttribute('aria-label', title)
  const header = el.createTHead().insertRow()
  for (const label of headings) {
    const th = node('th', '', label)
    th.scope = 'col'
    header.append(th)
  }
  const body = el.createTBody()
  for (const [label, ...values] of rows) {
    const row = body.insertRow()
    const th = node('th', '', label)
    th.scope = 'row'
    row.append(th)
    for (const value of values) row.insertCell().textContent = typeof value === 'number' ? format(value) : value
  }
  return el
}

function inference(totals, quota) {
  const { ai, tasks, blocked } = totals
  const box = node('div', 'stats-inference')
  const title = t('AI requests by task', 'Requêtes IA par tâche', 'KI-Anfragen je Aufgabe')
  const names = {
    link: t('Recipe links', 'Liens de recettes', 'Rezeptlinks'),
    photo: t('Photo scans', 'Lecture de photos', 'Fotoscans'),
    text: t('Text imports', 'Imports de texte', 'Textimporte'),
    search: t('Past web searches', 'Recherches Web passées', 'Frühere Websuchen'),
    translate: t('Translations', 'Traductions', 'Übersetzen'),
    cover: t('AI photos', 'Photos IA', 'KI-Fotos')
  }
  const amount = r => r.ok + r.failed
  const visible = modes.filter(mode => mode !== 'search' || amount(tasks[mode]))
  const average = r => amount(r) ? format(r.ms / amount(r) / 1000) + ' s' : '—'
  const row = (title, r) => [title, amount(r), r.ok, r.failed, average(r)]
  box.append(node('h3', '', title), table(title, [
    t('Task', 'Tâche', 'Aufgabe'), t('Total', 'Total', 'Gesamt'), 'OK',
    t('Failed', 'Échecs', 'Fehler'), t('Avg. time', 'Durée moy.', 'Ø Zeit')
  ], [...visible.map(mode => row(names[mode], tasks[mode])), row(t('Total', 'Total', 'Gesamt'), ai)]))
  const tokens = node('div', 'stats-tokens')
  const reported = ai.reported > 0
  tokens.append(quantities([
    [t('Input tokens', 'Jetons en entrée', 'Eingabetokens'), reported ? ai.input : '—'],
    [t('Output tokens', 'Jetons en sortie', 'Ausgabetokens'), reported ? ai.output : '—'],
    [t('Usage reported', 'Données reçues', 'Mit Tokenangaben'), format(ai.reported) + ' / ' + format(amount(ai))],
    [t('Rate limited', 'Limitées', 'Gedrosselt'), blocked]
  ]))
  box.append(tokens, hint(t('Counts completed OpenAI calls, including errors. Blocked requests are separate. Token totals include only calls that reported usage.',
    'Les appels OpenAI terminés incluent les échecs. Les requêtes bloquées sont comptées séparément. Seuls les jetons déclarés sont inclus.',
    'Gezählt werden abgeschlossene OpenAI-Aufrufe einschließlich Fehlern. Gedrosselte Anfragen zählen separat. Nur gemeldete Tokens sind enthalten.')))
  if (reported) {
    const breakdown = node('details', 'stats-history')
    const heading = t('Tokens by task', 'Jetons par tâche', 'Tokens je Aufgabe')
    breakdown.append(node('summary', '', heading), table(heading, [
      t('Task', 'Tâche', 'Aufgabe'), t('Input', 'Entrée', 'Eingabe'), t('Output', 'Sortie', 'Ausgabe'),
      t('Reports', 'Rapports', 'Angaben')
    ], modes.filter(mode => amount(tasks[mode])).map(mode => {
      const task = tasks[mode]
      return [names[mode], task.reported ? task.input : '—', task.reported ? task.output : '—',
        format(task.reported) + ' / ' + format(amount(task))]
    })))
    box.append(breakdown)
  }
  if (Number.isInteger(quota?.used) && quota.limit > 0) {
    const limit = node('div', 'stats-limit')
    const label = t('AI quota today', 'Quota IA du jour', 'KI-Kontingent heute')
    const track = node('span', 'stats-track')
    const bar = node('span')
    bar.style.width = Math.min(100, 100 * quota.used / quota.limit) + '%'
    track.append(bar)
    limit.append(node('strong', '', label), track, node('strong', '', quota.used + ' / ' + quota.limit),
      hint(t('Resets at midnight UTC', 'Remise à zéro à minuit UTC', 'Wird um 00:00 UTC zurückgesetzt')))
    box.append(limit)
  }
  return box
}

function dashboard(totals, snapshot) {
  const period = node('div', 'stats-period')
  const start = totals.daily.at(-1)?.date ?? snapshot.today
  const scope = t('All accounts', 'Tous les comptes', 'Alle Konten')
  const dates = (start === snapshot.today ? '' : dayLabel(start) + ' – ') + dayLabel(snapshot.today, true) + ' UTC'
  period.append(node('span', '', scope), node('span', '', dates))
  const history = node('details', 'stats-history')
  const title = t('Daily breakdown', 'Détail par jour', 'Tagesübersicht')
  history.append(node('summary', '', title), table(title, [
    t('Date', 'Date', 'Datum'), visitsLabel(), t('Views', 'Vues', 'Aufrufe'), aiLabel()
  ], totals.daily.map(day => [dayLabel(day.date), day.visits, day.views, day.requests])))
  const started = snapshot.since ? dayLabel(snapshot.since, true) : '—'
  history.append(hint(t('Tracking started', 'Début du suivi', 'Erfassung seit') + ' · ' + started +
    ' UTC · ' + t('90 days retained', '90 jours conservés', '90 Tage gespeichert')))
  const sections = [period, ...overview(totals), inference(totals, snapshot.quota), history]
  const counts = snapshot.totals
  if (counts) {
    const inventory = node('div', 'stats-inventory')
    inventory.append(node('h3', '', t('Across all cookbooks now', 'Tous les livres en ce moment', 'Aktueller Bestand aller Kochbücher')), quantities([
      [t('Recipes', 'Recettes'), counts.recipes],
      [t('With photos', 'Avec photo', 'Mit Foto'), counts.photos],
      [t('AI photos', 'Photos IA', 'KI-Fotos'), counts.generated],
      [t('Translations', 'Traductions', 'Übersetzungen'), counts.translations],
      [t('To buy', 'À acheter', 'Zu kaufen'), counts.toBuy],
      [t('Checked off', 'Cochés', 'Abgehakt'), counts.checked],
      [t('Favorites', 'Favoris', 'Favoriten'), counts.favorites],
      [t('Pantry items', 'Garde-manger', 'Vorräte'), counts.pantry]
    ]))
    sections.push(inventory)
  }
  return sections
}

export function setupStatistics(panel) {
  const tracker = activity({ request: account.request })
  const content = panel.querySelector('#stats-content')
  const message = panel.querySelector('#stats-message')
  const refresh = panel.querySelector('#refresh-stats')
  const range = panel.querySelector('#stats-range')
  let period = 7, snapshot, current

  function draw() {
    const totals = summarizeStats(snapshot, period)
    for (const button of range.children) button.setAttribute('aria-pressed', Number(button.value) === period)
    content.replaceChildren(...dashboard(totals, snapshot))
    range.hidden = false
  }
  for (const button of range.children) button.onclick = () => {
    period = Number(button.value)
    draw()
  }

  async function load() {
    current?.abort()
    const controller = current = new AbortController()
    refresh.disabled = true
    message.textContent = t('Loading activity…', 'Chargement de l’activité…', 'Aktivität wird geladen…')
    try {
      const result = await tracker.read(AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
      if (controller.signal.aborted) return
      snapshot = result
      draw()
      message.textContent = ''
    } catch {
      if (controller.signal.aborted) return
      content.replaceChildren()
      snapshot = undefined
      range.hidden = true
      message.textContent = t('Site activity is unavailable. Try refreshing in a moment.',
        'Les statistiques sont indisponibles. Réessayez dans un instant.',
        'Die Statistik ist gerade nicht verfügbar. Bitte später aktualisieren.')
    } finally {
      if (current === controller) refresh.disabled = false
    }
  }
  refresh.onclick = load
  return load
}
