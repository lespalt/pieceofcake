// Renders the admin spending overview, daily comparisons, breakdowns and monthly warning.
import { language, t } from './i18n.js'
import { costReport, warningState } from './cost-report.js'

function el(tag, text = '', className = '') {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  return node
}

const locale = () => ({ en: 'en-US', fr: 'fr-CA', de: 'de-DE' })[language()]
const official = () => t('OpenAI spend', 'Dépenses OpenAI', 'OpenAI-Kosten')
const estimated = () => t('Estimate', 'Estimation', 'Schätzung')
const pending = () => t('No data', 'Aucune donnée', 'Keine Daten')
const calls = () => t('Calls', 'Appels', 'Aufrufe')
const delta = () => t('Difference', 'Écart', 'Differenz')
const hint = text => el('p', text, 'hint')
const feature = () => t('Feature', 'Fonction', 'Funktion')
const model = () => t('Model', 'Modèle', 'Modell')
const empty = () => t('No requests in this period.', 'Aucune requête pendant cette période.', 'Keine Anfragen in diesem Zeitraum.')
const shortDate = day => new Date(day).toLocaleDateString(locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' })

function usd(value) {
  if (value == null) return '—'
  const small = value !== 0 && Math.abs(value) < .01
  const formatted = (small && Math.abs(value) < .000001 ? .000001 : value).toLocaleString(locale(), {
    style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2, maximumFractionDigits: small ? 6 : 4
  })
  return small && Math.abs(value) < .000001 ? (value > 0 ? '< ' : '> −') + formatted : formatted
}

function costTable(headings, rows) {
  const wrap = el('div', '', 'cost-table-wrap')
  const table = el('table', '', 'cost-table')
  const tr = table.createTHead().insertRow()
  for (const label of headings) {
    const th = el('th', label)
    th.scope = 'col'
    tr.append(th)
  }
  const body = table.createTBody()
  for (const values of rows) {
    const row = body.insertRow()
    const label = el('th', values[0])
    label.scope = 'row'
    row.append(label)
    for (const value of values.slice(1)) row.insertCell().textContent = value
  }
  wrap.append(table)
  return wrap
}

function billingNote(data) {
  const { status, syncedAt, filteredByKey } = data.billing
  const messages = {
    unconfigured: t('Estimates only. Connect OpenAI billing to compare reported spend.', 'Estimations seulement. Connectez la facturation OpenAI pour comparer les dépenses.', 'Nur Schätzungen. Verbinde die OpenAI-Abrechnung für einen Kostenvergleich.'),
    denied: t('OpenAI denied access. Check the admin key and its usage permissions.', 'Accès refusé par OpenAI. Vérifiez la clé admin et les droits de lecture.', 'OpenAI verweigert den Zugriff. Prüfe den Admin-Schlüssel und die Leserechte.'),
    invalid: t('Check the reporting key, project ID and optional key ID on the server.', 'Vérifiez la clé de suivi et les identifiants du projet et de la clé sur le serveur.', 'Prüfe den Berichtsschlüssel, die Projekt-ID und die optionale Schlüssel-ID auf dem Server.'),
    busy: t('Billing sync in progress.', 'Synchronisation de la facturation en cours.', 'Abrechnung wird aktualisiert.'),
    limited: t('OpenAI has temporarily limited billing requests.', 'OpenAI limite temporairement les demandes de facturation.', 'OpenAI begrenzt derzeit Abrechnungsanfragen.')
  }
  const note = el('div', '', 'cost-sync')
  if (status !== 'ok') note.append(hint(messages[status] ?? t('OpenAI billing is temporarily unavailable.', 'La facturation OpenAI est temporairement indisponible.', 'Die OpenAI-Abrechnung ist derzeit nicht verfügbar.')))
  if (syncedAt) {
    const scope = filteredByKey ? t('Selected API key', 'Clé API sélectionnée', 'Gewählter API-Schlüssel') :
      t('Entire OpenAI project', 'Projet OpenAI entier', 'Gesamtes OpenAI-Projekt')
    const time = new Date(syncedAt).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
    note.append(hint(scope + ' · ' + t('Last sync', 'Dernière synchro', 'Letzter Abruf') + ' ' + time + ' UTC'))
  }
  if (status === 'unconfigured') {
    const info = el('details')
    info.append(el('summary', t('How to connect', 'Comment se connecter', 'Verbindung einrichten')),
      hint(t('On your deployment PC, configure the reporting key and project ID, then run npm run hosting:costs. Keep the key out of the browser.',
        'Sur le PC de déploiement, configurez la clé de suivi et l’identifiant du projet, puis lancez npm run hosting:costs. Ne saisissez pas la clé dans le navigateur.',
        'Hinterlege Berichtsschlüssel und Projekt-ID auf dem Deployment-PC und führe npm run hosting:costs aus. Gib den Schlüssel nie im Browser ein.')))
    note.append(info)
  }
  return note
}

function summary(report) {
  const cards = el('dl', '', 'cost-summary')
  function card(label, amount, source) {
    const item = el('div')
    const value = el('dd', usd(amount))
    value.append(el('small', amount === null ? pending() : source))
    item.append(el('dt', label), value)
    cards.append(item)
  }
  for (const [label, totals] of [
    [t('Today', 'Aujourd’hui', 'Heute'), report.today],
    [t('This month', 'Ce mois-ci', 'Dieser Monat'), report.month],
    [t('Last month', 'Mois dernier', 'Letzter Monat'), report.last]
  ]) {
    const actual = totals.actual !== null
    const partial = actual ? totals.reported < totals.days : !totals.complete
    const source = actual ? official() : estimated()
    card(label, totals.actual ?? totals.estimate, partial ? source + ' · ' + t('partial', 'partiel', 'teilweise') : source)
  }
  card(t('Projected month', 'Prévision du mois', 'Monatsprognose'), report.forecast, report.forecastActual ? official() : estimated())
  return cards
}

function monthlyWarning(data, api, report) {
  const box = el('div', '', 'cost-warning')
  const heading = el('div', '', 'row')
  const title = el('strong')
  const details = el('details')
  details.append(el('summary', t('Set warning', 'Définir une alerte', 'Warnung einstellen')))
  const fields = el('div', '', 'cost-edit')
  const label = el('label', t('Monthly threshold in USD', 'Seuil mensuel en USD', 'Monatsgrenze in USD'))
  const input = el('input')
  input.type = 'number'
  input.min = '0.01'
  input.step = '0.01'
  input.max = '999999.99'
  input.inputMode = 'decimal'
  input.required = true
  label.append(input)
  const save = el('button', t('Save', 'Enregistrer', 'Speichern'), 'primary')
  const clear = el('button', t('Turn off', 'Désactiver', 'Deaktivieren'), 'text-button')
  const message = hint('')
  message.setAttribute('role', 'status')
  const bar = el('progress')
  const info = hint(t('Shown here only. The warning does not stop requests.', 'Alerte affichée ici seulement. Elle ne bloque pas les requêtes.', 'Die Warnung erscheint nur hier. Anfragen laufen weiter.'))
  function update() {
    const state = warningState(report.month, data.budgetCents)
    input.value = state ? state.limit.toFixed(2) : ''
    clear.hidden = !state
    box.classList.toggle('is-over', !!state?.reached)
    title.textContent = state?.reached ? t('Monthly warning reached', 'Seuil mensuel atteint', 'Monatsgrenze erreicht') :
      t('Monthly warning', 'Alerte mensuelle', 'Monatswarnung')
    if (state) title.textContent += ' · ' + usd(state.spent) + ' / ' + usd(state.limit) +
      ' (' + (state.actual ? official() : estimated()) + ')'
    bar.hidden = !state || state.spent === null
    bar.setAttribute('aria-label', title.textContent)
    if (state) { bar.max = state.limit; bar.value = Math.max(0, state.spent) }
  }
  async function change(cents) {
    save.disabled = clear.disabled = true
    try {
      const saved = await api('costs', { action: 'warning', cents })
      data.budgetCents = saved.budgetCents
      details.open = false
      message.textContent = ''
      update()
    } catch {
      message.textContent = t('Unable to save the warning.', 'Impossible d’enregistrer l’alerte.', 'Warnung konnte nicht gespeichert werden.')
    } finally { save.disabled = clear.disabled = false }
  }
  save.onclick = () => { if (input.reportValidity()) void change(Math.round(input.valueAsNumber * 100)) }
  clear.onclick = () => change(null)
  fields.append(label, save, clear)
  details.append(fields, info)
  heading.append(title)
  box.append(heading, details, bar, message)
  update()
  return box
}

function chart(days) {
  const box = el('div', '', 'cost-chart')
  const plot = el('div', '', 'cost-plot')
  const readout = el('div', '', 'cost-day')
  readout.setAttribute('aria-live', 'polite')
  const max = Math.max(...days.flatMap(day => [Math.abs(day.actual), Math.abs(day.estimate)]), 0.000001)
  const bars = el('div', '', 'cost-bars')
  if (!days.some(day => day.actual || day.estimate)) {
    bars.dataset.empty = days.some(day => day.estimate !== null || day.actual !== null)
      ? t('No spending recorded', 'Aucune dépense enregistrée', 'Keine Kosten erfasst')
      : pending()
  }
  function focusDay(index) {
    const day = days[index]
    Array.from(bars.children).forEach((item, i) => {
      item.setAttribute('aria-pressed', String(i === index))
      item.tabIndex = i === index ? 0 : -1
    })
    readout.replaceChildren(el('strong', shortDate(day.date)), el('span', official() + ' ' + usd(day.actual), 'actual'),
      el('span', estimated() + ' ' + usd(day.estimate) + (day.calls > day.priced ? '*' : ''), 'estimate'),
      el('span', delta() + ' ' + usd(day.difference)))
  }
  days.forEach((day, i) => {
    const button = el('button')
    const label = shortDate(day.date) + ' · ' + official() + ' ' + usd(day.actual) + ' · ' + estimated() + ' ' + usd(day.estimate)
    button.title = label
    button.setAttribute('aria-label', label)
    for (const key of ['actual', 'estimate']) {
      const value = day[key]
      const column = el('span', '', key)
      if (value !== null) {
        column.style.height = Math.abs(value) / max * 100 + '%'
        if (value !== 0) column.classList.add('nonzero')
        if (value < 0) column.classList.add('credit')
      } else column.classList.add('missing')
      button.append(column)
    }
    button.onclick = () => focusDay(i)
    button.onkeydown = event => {
      const target = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: days.length - 1 }[event.key]
      if (!bars.children[target]) return
      event.preventDefault()
      focusDay(target)
      bars.children[target].focus()
    }
    bars.append(button)
  })
  const dates = el('div', '', 'cost-dates')
  for (const i of new Set([0, Math.floor(days.length / 2), days.length - 1])) dates.append(el('span', shortDate(days[i].date)))
  plot.append(bars, dates)
  box.append(plot, readout)
  focusDay(days.length - 1)
  requestAnimationFrame(() => { plot.scrollLeft = plot.scrollWidth })
  return box
}

function breakdown(report, taskName) {
  const { features, models, settings, total, selection } = report
  const box = el('div', '', 'cost-breakdown')
  const price = row => usd(row.priced ? row.usd : null) + (row.calls > row.priced ? '*' : '')
  const avg = row => usd(row.priced ? row.usd / row.priced : null)
  const average = t('Per call', 'Par appel', 'Pro Aufruf')
  const name = key => key || t('Unattributed', 'Non attribué', 'Nicht zugeordnet')
  const heading = el('div', '', 'row')
  heading.append(el('h3', t('By feature', 'Par fonction', 'Nach Funktion')))
  if (total.perRecipe !== null) heading.append(hint(t('Average per recipe added', 'Moyenne par recette ajoutée', 'Ø pro neuem Rezept') + ' · ' + usd(total.perRecipe)))
  box.append(heading)
  if (features.length) {
    const rows = features.map(row => [taskName(row.name), row.calls, avg(row), price(row)])
    box.append(costTable([feature(), calls(), average, estimated()], rows))
  } else box.append(hint(total.calls ? pending() : empty()))
  if (total.calls > total.priced) box.append(hint(t(
    '* Estimates and averages include only priced calls. Unpriced or historical calls',
    '* Seuls les appels chiffrés entrent dans les estimations et les moyennes. Appels sans prix ou anciens',
    '* Schätzungen und Mittelwerte berücksichtigen nur Aufrufe mit Preis. Aufrufe ohne Preis oder aus früheren Daten') + ' · ' + (total.calls - total.priced)))
  if (models.length) {
    box.append(el('h3', t('By model', 'Par modèle', 'Nach Modell')),
      costTable([model(), calls(), estimated(), official()], models.map(row =>
        [name(row.name), row.calls || '—', price(row), usd(row.actual)])))
    if (total.actual !== null) box.append(hint(t('OpenAI may bill a different model name. Unmatched charges stay separate.',
      'Le nom du modèle facturé peut différer. Les frais sans correspondance restent séparés.',
      'Die Modellnamen in der Abrechnung können abweichen. Nicht zugeordnete Kosten stehen separat.')))
  }
  if (settings.length) {
    const details = el('details')
    details.append(el('summary', t('Models and settings by feature', 'Modèles et réglages par fonction', 'Modelle und Einstellungen je Funktion')),
      costTable([feature(), model(), calls(), average, estimated()], settings.map(row =>
        [taskName(row.task), [name(row.model), row.effort ?? row.quality].filter(Boolean).join(' · '), row.calls, avg(row), price(row)])))
    box.append(details)
  }
  const daily = el('details')
  daily.append(el('summary', t('Daily reconciliation', 'Rapprochement quotidien', 'Täglicher Abgleich')),
    costTable(['UTC', official(), estimated(), delta()], [...selection].reverse().map(day =>
      [shortDate(day.date), usd(day.actual), usd(day.estimate) + (day.calls > day.priced ? '*' : ''), usd(day.difference)])))
  box.append(daily)
  return box
}

export function showCosts(panel, api, data, taskName, attempt = 0) {
  const header = el('header', '', 'row')
  const refresh = el('button', t('Refresh', 'Actualiser', 'Aktualisieren'), 'text-button')
  refresh.prepend(document.querySelector('#refresh-stats svg').cloneNode(true))
  header.append(el('h2', t('AI costs', 'Coûts de l’IA', 'KI-Kosten') + ' · USD'), refresh)
  const message = hint('')
  message.setAttribute('role', 'status')
  const period = el('select')
  const title = t('Daily spend', 'Dépenses par jour', 'Tägliche Kosten')
  period.setAttribute('aria-label', title)
  for (const [id, label] of [
    ['7', t('7 days', '7 jours', '7 Tage')], ['30', t('30 days', '30 jours', '30 Tage')],
    ['90', t('90 days', '90 jours', '90 Tage')], ['month', t('This month', 'Ce mois-ci', 'Dieser Monat')],
    ['last', t('Last month', 'Mois dernier', 'Letzter Monat')]
  ]) period.add(new Option(label, id))
  period.value = panel.dataset.period || '30'
  const report = costReport(data, period.value)
  const selector = el('div', '', 'row')
  selector.append(el('h3', title), period)
  const results = el('div', '', 'cost-results')
  function draw(view) {
    const { total, selection } = view
    const totals = el('div', '', 'cost-totals')
    for (const [label, amount, count] of [[official(), total.actual, total.reported], [estimated(), total.estimate, total.tracked], [delta(), total.difference]]) {
      const item = el('div', label)
      const partial = count < total.days || (label === estimated() && total.calls > total.priced)
      item.append(el('strong', usd(amount)))
      if (amount !== null && partial) item.append(el('small', t('Partial', 'Partiel', 'Teilweise')))
      totals.append(item)
    }
    results.replaceChildren(totals, chart(selection), hint(t(
      'UTC days. Difference is OpenAI spend minus the estimate for complete data. Today’s charges can change. Dashes indicate missing data.',
      'Jours UTC. L’écart correspond aux dépenses OpenAI moins l’estimation si les données sont complètes. Les frais du jour peuvent changer. Un tiret indique une donnée manquante.',
      'UTC-Tage. Differenz aus OpenAI-Kosten und Schätzung bei vollständigen Daten. Heutige Kosten können sich ändern. Striche kennzeichnen fehlende Werte.')),
    breakdown(view, taskName))
  }
  period.onchange = () => {
    panel.dataset.period = period.value
    draw(costReport(data, period.value))
  }
  refresh.onclick = async () => {
    refresh.disabled = true
    message.textContent = t('Refreshing…', 'Actualisation…', 'Wird aktualisiert…')
    try {
      const next = await api('costs', { action: 'refresh' })
      if (panel.contains(refresh)) showCosts(panel, api, next, taskName)
    } catch {
      message.textContent = t('Refresh failed. Showing the previous report.', 'Échec de l’actualisation. Rapport précédent affiché.', 'Aktualisierung fehlgeschlagen. Der vorherige Bericht wird angezeigt.')
      refresh.disabled = false
    }
  }
  // The first hosted session may already be fetching the daily report. Check
  // the cache again without forcing another sync or disturbing an open editor.
  if (data.billing.status === 'busy' && attempt < 4) {
    const active = () => panel.contains(refresh) && !panel.hidden && !refresh.disabled && !panel.querySelector('details[open]')
    setTimeout(async () => {
      if (!active()) return
      try {
        const next = await api('costs')
        if (active()) showCosts(panel, api, next, taskName, attempt + 1)
      } catch { /* Leave the current report and the manual refresh button available. */ }
    }, 1200 * 2 ** attempt)
  }
  draw(report)
  panel.replaceChildren(header, message, summary(report), billingNote(data), monthlyWarning(data, api, report), selector, results,
    hint(t('Estimates start', 'Début des estimations', 'Schätzungen ab') + ' ' + data.since +
      ' · ' + t('Price list', 'Tarifs', 'Preisliste') + ' ' + data.priceDate + '. ' +
      t('Forecast uses complete days this month. Per-recipe cost divides estimated spend by recipes added.',
        'La prévision utilise les jours complets du mois. Le coût par recette divise les dépenses estimées par les recettes ajoutées.',
        'Die Prognose nutzt vollständige Tage dieses Monats. Kosten pro Rezept sind die geschätzten Ausgaben geteilt durch neu angelegte Rezepte.')))
}
