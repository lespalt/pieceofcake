// Builds the admin screens for statistics, costs, accounts, AI settings, prompts and logs.
import { t, setPreferences } from './i18n.js'
import { account } from './session.js'
import { setupStatistics } from './statistics.js'
import { showCosts } from './costs.js'
import { modelSettings } from './model-settings.js'

function node(tag, text = '', className = '') {
  const el = document.createElement(tag)
  el.textContent = text
  el.className = className
  return el
}

function button(text, className = 'text-button', action) {
  const el = node('button', text, className)
  el.type = action ? 'button' : 'submit'
  if (action) el.onclick = action
  return el
}

const hint = text => node('p', text, 'hint')
const cancel = () => t('Cancel', 'Annuler', 'Abbrechen')
const reset = () => t('Reset password', 'Réinitialiser le mot de passe', 'Passwort zurücksetzen')
const remove = () => t('Remove account', 'Supprimer le compte', 'Konto entfernen')
const create = () => t('Add account', 'Ajouter un compte', 'Konto hinzufügen')

function status() {
  const el = node('p', '', 'admin-status')
  el.setAttribute('role', 'status')
  return el
}

function failure(error) {
  if ([401, 403].includes(error.status)) return t('Sign in again as admin.', 'Reconnectez-vous au compte admin.', 'Melde dich erneut als Admin an.')
  if (error.status === 429) return t('Please wait a few minutes before trying again.',
    'Attendez quelques minutes avant de réessayer.', 'Warte vor dem nächsten Versuch ein paar Minuten.')
  switch (error.code) {
    case 'INVALID_MODEL':
    case 'INVALID_QUALITY':
    case 'INVALID_EFFORT':
      return t('Check the model and settings for each task.', 'Vérifiez le modèle et les paramètres de chaque tâche.', 'Prüfe die Modelle und Einstellungen für jede Aufgabe.')
    case 'UNAVAILABLE_MODEL':
      return t('A model is unavailable for this project. Refresh the list and choose another.',
        'Un modèle est indisponible pour ce projet. Actualisez la liste et choisissez-en un autre.',
        'Ein Modell ist für dieses Projekt nicht verfügbar. Aktualisiere die Liste und wähle ein anderes.')
    case 'DUPLICATE':
      return t('That username is taken.', 'Ce nom est déjà utilisé.', 'Dieser Benutzername ist vergeben.')
    case 'INVALID_USERNAME':
      return t('Choose a different username.', 'Choisissez un autre nom.', 'Wähle einen anderen Benutzernamen.')
    case 'INVALID_PASSWORD':
      return t('Use 12 to 200 characters.', 'Utilisez de 12 à 200 caractères.', 'Verwende 12 bis 200 Zeichen.')
    case 'NOT_FOUND':
      return t('This account no longer exists.', 'Ce compte n’existe plus.', 'Dieses Konto existiert nicht mehr.')
    default:
      return t('Could not complete the request. Reopen Administration to check the latest settings.',
        'La requête a échoué. Rouvrez l’administration pour vérifier les paramètres.',
        'Anfrage fehlgeschlagen. Öffne die Verwaltung erneut, um die Einstellungen zu prüfen.')
  }
}

function taskName(task) {
  const names = {
    text: t('Pasted text', 'Texte collé', 'Eingefügter Text'),
    photo: t('Photo scans', 'Lecture de photos', 'Fotoscans'),
    link: t('Recipe links', 'Liens de recettes', 'Rezeptlinks'),
    translate: t('Translations', 'Traductions', 'Übersetzungen'),
    cover: t('Generated photos', 'Photos générées', 'Erstellte Fotos')
  }
  return Object.hasOwn(names, task) ? names[task] : task
}

const effortLabel = () => t('Reasoning effort', 'Effort de raisonnement', 'Denkaufwand')
const qualityLabel = () => t('Image quality', 'Qualité de l’image', 'Bildqualität')
function levelName(level, image = false) {
  return ({
    none: t('None', 'Aucun', 'Keiner'), auto: t('Automatic', 'Automatique', 'Automatisch'),
    low: t('Low', 'Faible', 'Niedrig'), medium: t('Medium', image ? 'Moyenne' : 'Moyen', 'Mittel'),
    high: t('High', image ? 'Élevée' : 'Élevé', 'Hoch'), xhigh: t('Very high', image ? 'Très élevée' : 'Très élevé', 'Sehr hoch'),
    max: t('Maximum', 'Maximum', 'Maximal')
  })[level] ?? level
}

function modelEditor(panel, api, saved) {
  let draft = modelSettings(saved), catalog
  const heading = node('header', '', 'row')
  const refresh = button(t('Refresh models', 'Actualiser les modèles', 'Modelle aktualisieren'), 'text-button', loadModels)
  const icon = document.querySelector('#refresh-stats svg').cloneNode(true)
  refresh.prepend(icon)
  heading.append(node('h2', t('AI models', 'Modèles IA', 'KI-Modelle')), refresh)
  const form = node('form', '', 'admin-models')
  const note = hint(t(
    'These settings apply to all accounts. Higher effort and image quality can increase cost and processing time.',
    'Ces paramètres s’appliquent à tous les comptes. Un effort ou une qualité d’image plus élevés peuvent augmenter le coût et le délai.',
    'Diese Einstellungen gelten für alle Konten. Mehr Denkaufwand und höhere Bildqualität können die Kosten und die Wartezeit erhöhen.'))
  const listStatus = node('p', '', 'hint model-list-status')
  listStatus.setAttribute('role', 'status')
  const fields = node('fieldset')
  const message = status()
  const footer = node('footer')
  const save = button(t('Save settings', 'Enregistrer', 'Speichern'), 'primary')
  const restore = button(t('Restore defaults', 'Valeurs par défaut', 'Standardwerte'), 'quiet', () => {
    draft.reset(true)
    draw()
    update(draft.changed() ? t('Save to apply these defaults.', 'Enregistrez pour appliquer ces valeurs.', 'Speichere, um die Standardwerte zu übernehmen.') : '')
  })
  function update(text = '') {
    save.disabled = refresh.disabled || !draft.changed()
    message.textContent = text
  }

  function draw() {
    fields.replaceChildren()
    for (const task of draft.tasks) {
      const row = node('div', '', 'model-row')
      const title = taskName(task)
      const modelTitle = t('Model', 'Modèle', 'Modell')
      const label = node('label')
      const { ids, missing } = draft.choices(task)
      const select = dropdown(title + ' · ' + modelTitle, ids.map(id => [id, id]))
      select.name = task
      select.value = draft.values.models[task]
      label.append(node('span', modelTitle), select)
      if (missing) {
        select.selectedOptions[0].disabled = true
        label.append(node('small', t('Missing from the current list', 'Absent de la liste actuelle', 'Nicht in der aktuellen Liste')))
      }
      const setting = node('div', '', 'model-level')
      function showLevels() {
        const levels = draft.levels(task)
        setting.replaceChildren()
        if (!levels.length) return
        const cover = task === 'cover'
        const caption = cover ? qualityLabel() : effortLabel()
        const control = node('label')
        const options = dropdown(title + ' · ' + caption, levels.map(level => [level, levelName(level, cover)]))
        options.name = cover ? 'quality' : 'effort-' + task
        options.value = cover ? draft.values.quality : draft.values.efforts[task]
        options.onchange = () => {
          if (cover) draft.values.quality = options.value
          else draft.values.efforts[task] = options.value
          update()
        }
        control.append(node('span', caption), options)
        setting.append(control)
      }
      select.onchange = () => {
        draft.choose(task, select.value)
        label.querySelector('small')?.remove()
        showLevels()
        update()
      }
      row.append(node('h3', title), label, setting)
      fields.append(row)
      showLevels()
    }
  }

  async function loadModels() {
    refresh.disabled = save.disabled = true
    listStatus.textContent = t('Checking available models…', 'Vérification des modèles disponibles…', 'Verfügbare Modelle werden abgefragt…')
    try {
      catalog = await api('model-options')
      draft.refresh(catalog)
      draw()
      listStatus.textContent = t('Available from OpenAI', 'Disponibles sur OpenAI', 'Bei OpenAI verfügbar') +
        ' · ' + catalog.text.length + ' ' + t('recipe models', 'modèles de recettes', 'Rezeptmodelle') +
        ' · ' + catalog.cover.length + ' ' + t('image models', 'modèles d’images', 'Bildmodelle')
    } catch (error) {
      listStatus.textContent = error.status === 429 ? failure(error) : t(
        'Couldn’t refresh the OpenAI list. Your current selections are still available.',
        'Impossible d’actualiser la liste OpenAI. Vos sélections restent disponibles.',
        'Die OpenAI-Liste konnte nicht aktualisiert werden. Deine Auswahl bleibt verfügbar.')
    } finally {
      refresh.disabled = false
      update(message.textContent)
    }
  }
  footer.append(restore, save)
  form.append(note, listStatus, fields, message, footer)
  panel.replaceChildren(heading, form)
  form.onsubmit = async event => {
    event.preventDefault()
    if (save.disabled || refresh.disabled) return
    fields.disabled = save.disabled = restore.disabled = refresh.disabled = true
    message.textContent = t('Saving settings…', 'Enregistrement des paramètres…', 'Einstellungen werden gespeichert…')
    try {
      draft = modelSettings(await api('models', draft.values))
      if (catalog) draft.refresh(catalog)
      draw()
      update(t('Settings saved.', 'Paramètres enregistrés.', 'Einstellungen gespeichert.'))
    } catch (error) {
      update(failure(error))
    } finally {
      fields.disabled = restore.disabled = refresh.disabled = false
      update(message.textContent)
    }
  }
  draw()
  void loadModels()
}

function accountManager(panel, api, data) {
  const title = node('h2', t('Accounts', 'Comptes', 'Konten'))
  const message = status()
  const list = node('ul', '', 'admin-accounts')
  const add = button(create(), 'secondary', () => edit('create'))
  const heading = node('div', '', 'row')
  heading.append(title, add)
  const description = hint(t('Each account has its own cookbook, grocery list, favorites and pantry. To share them, sign in with the same username and password.',
    'Chaque compte a son livre de recettes, sa liste d’épicerie, ses favoris et son garde-manger. Pour les partager, utilisez les mêmes identifiants.',
    'Jedes Konto hat ein eigenes Kochbuch, eine Einkaufsliste, Favoriten und Vorräte. Zum Teilen meldet euch mit demselben Benutzernamen und Passwort an.'))
  function show() {
    list.replaceChildren()
    if (!data.members.length) list.append(node('li', t('No accounts yet.', 'Aucun compte pour le moment.', 'Noch keine Konten.')))
    for (const username of data.members) {
      const row = node('li')
      const change = button(reset(), 'text-button', () => edit('reset', username))
      const discard = button(remove(), 'quiet', () => edit('remove', username))
      change.setAttribute('aria-label', reset() + ' · ' + username)
      discard.setAttribute('aria-label', remove() + ' · ' + username)
      row.append(node('strong', username), change, discard)
      list.append(row)
    }
    panel.replaceChildren(heading, description, message, list)
  }
  function edit(action, username) {
    const form = node('form', '', 'admin-account-form')
    form.method = 'post'
    const removing = action === 'remove'
    const label = removing ? remove() : username ? reset() : create()
    const banner = node('h3', username ? label + ' · ' + username : label)
    const name = node('input')
    const password = node('input')
    form.append(banner)
    if (!username) {
      const title = node('label', t('Username', 'Nom d’utilisateur', 'Benutzername'))
      name.name = 'username'
      name.setAttribute('aria-label', title.textContent)
      name.autocomplete = 'off'
      name.autocapitalize = 'none'
      name.spellcheck = false
      name.required = true
      name.minLength = 2
      name.maxLength = 32
      const help = hint(t('Start with a letter. Use 2–32 characters from a–z, 0–9, dots, underscores and hyphens.',
        'Commencez par une lettre. Utilisez de 2 à 32 caractères parmi a–z, 0–9, les points, les traits de soulignement et les traits d’union.',
        'Beginne mit einem Buchstaben. Verwende 2–32 Zeichen aus a–z, 0–9, Punkten, Unterstrichen und Bindestrichen.'))
      help.id = 'admin-username-hint'
      name.setAttribute('aria-describedby', help.id)
      title.append(name, help)
      form.append(title)
    } else {
      form.append(hint(removing
        ? t('This signs everyone out of this account. Its data stays archived on the server. Reusing the name creates an empty cookbook.',
          'Toutes les sessions de ce compte seront fermées. Les données resteront archivées sur le serveur. Réutiliser ce nom créera un livre vide.',
          'Alle werden von diesem Konto abgemeldet. Die Daten bleiben auf dem Server archiviert. Ein neues Konto mit demselben Namen startet mit einem leeren Kochbuch.')
        : t('Resetting the password signs this member out on all devices.',
          'La réinitialisation déconnectera ce membre sur tous ses appareils.',
          'Beim Zurücksetzen wird dieses Mitglied auf allen Geräten abgemeldet.')))
    }
    if (!removing) {
      const title = node('label', t('New password', 'Nouveau mot de passe', 'Neues Passwort'))
      password.type = 'password'
      password.name = 'password'
      password.setAttribute('aria-label', title.textContent)
      password.autocomplete = 'new-password'
      password.required = true
      password.minLength = 12
      password.maxLength = 200
      const help = hint(t('12 to 200 characters', 'De 12 à 200 caractères', '12 bis 200 Zeichen'))
      help.id = 'admin-password-hint'
      password.setAttribute('aria-describedby', help.id)
      title.append(password, help)
      form.append(title)
    }
    const footer = node('footer')
    const submit = button(label, 'primary')
    const back = button(cancel(), 'quiet', () => { show(); add.focus() })
    footer.append(back, submit)
    message.textContent = ''
    form.append(message, footer)
    panel.replaceChildren(form)
    if (removing) back.focus()
    else if (username) password.focus()
    else name.focus()
    form.onsubmit = async event => {
      event.preventDefault()
      if (submit.disabled) return
      const input = { action, username: username || name.value.trim().toLowerCase() }
      if (!removing) input.password = password.value
      submit.disabled = back.disabled = name.disabled = password.disabled = true
      message.textContent = t('Saving…', 'Enregistrement…', 'Speichern…')
      try {
        data = await api('accounts', input)
        password.value = ''
        message.textContent = t('Accounts updated.', 'Comptes mis à jour.', 'Konten aktualisiert.')
        show()
        add.focus()
      } catch (error) {
        message.textContent = failure(error)
        submit.disabled = back.disabled = name.disabled = password.disabled = false
      }
    }
  }
  show()
}

function dropdown(label, options) {
  const select = node('select')
  select.setAttribute('aria-label', label)
  for (const [value, text] of options) select.append(new Option(text, value))
  return select
}

const languages = { en: 'English', fr: 'Français', de: 'Deutsch' }
const languageLabel = () => t('Language', 'Langue', 'Sprache')

// Each entry comes from the same template used to build a provider request.
// The task keys and their language variants are deliberately not enumerated here.
function showPrompts(panel, api, { prompts }) {
  const heading = node('h2', t('Inference prompts', 'Instructions de l’IA', 'KI-Prompts'))
  const note = hint(t(
    'Read-only templates used for live requests. Placeholders stand in for recipe text, photos and other input.',
    'Modèles en lecture seule utilisés pour les requêtes. Les variables représentent le texte, les photos et les autres données.',
    'Schreibgeschützte Vorlagen für KI-Anfragen. Platzhalter stehen für Rezepttexte, Fotos und andere Eingaben.'))
  const choices = node('div', '', 'prompt-controls')
  const tasks = [...new Set(prompts.map(entry => entry.task))]
  const task = dropdown(t('Task', 'Tâche', 'Aufgabe'), tasks.map(key => [key, taskName(key)]))
  const language = dropdown(t('Prompt language', 'Langue de la requête', 'Prompt-Sprache'), [])
  choices.append(task, language)
  const model = node('p', '', 'prompt-model')
  const prompt = node('pre')
  const full = node('details')
  const request = node('pre')
  full.append(node('summary', t('Full request template', 'Requête complète', 'Vollständige Anfragevorlage')), request)
  function draw() {
    const entry = prompts.find(p => p.task === task.value && (p.language ?? '') === language.value)
    model.textContent = t('Model', 'Modèle', 'Modell') + ' · ' + entry.model
    const effort = entry.request.reasoning?.effort
    if (effort) model.textContent += '  ·  ' + effortLabel() + ' · ' + levelName(effort)
    if (entry.request.quality) model.textContent += '  ·  ' + qualityLabel() + ' · ' + levelName(entry.request.quality, true)
    prompt.textContent = entry.prompt
    request.textContent = JSON.stringify(entry.request, null, 2)
  }
  task.onchange = () => {
    const preferred = language.value || document.documentElement.lang.split('-')[0]
    const variants = prompts.filter(p => p.task === task.value).map(p => p.language)
    language.replaceChildren()
    for (const lang of variants) language.append(new Option(languages[lang] ?? lang ?? '', lang ?? ''))
    language.hidden = variants.length === 1 && !variants[0]
    if (variants.includes(preferred)) language.value = preferred
    draw()
  }
  language.onchange = draw
  task.onchange()
  panel.replaceChildren(heading, note, choices, model, prompt, full)
}

function showLogs(panel, api, { events, limit }) {
  const labels = {
    login: t('Signed in', 'Connexion', 'Anmeldung'),
    logout: t('Signed out', 'Déconnexion', 'Abmeldung'),
    'login-failed': t('Sign-in failed', 'Échec de connexion', 'Anmeldung fehlgeschlagen'),
    create: t('Account created', 'Compte créé', 'Konto erstellt'),
    reset: t('Password reset', 'Mot de passe réinitialisé', 'Passwort zurückgesetzt'),
    remove: t('Account removed', 'Compte supprimé', 'Konto entfernt'),
    models: t('AI models saved', 'Modèles IA enregistrés', 'KI-Modelle gespeichert'),
    migration: t('Cookbooks separated', 'Livres de recettes séparés', 'Kochbücher getrennt'),
    inference: t('AI request', 'Requête IA', 'KI-Anfrage')
  }
  const header = node('div', '', 'row')
  const refresh = button(t('Refresh', 'Actualiser', 'Aktualisieren'), 'text-button', async () => {
    refresh.disabled = true
    try { showLogs(panel, api, await api('logs')) }
    catch (error) { message.textContent = failure(error); refresh.disabled = false }
  })
  header.append(node('h2', t('Activity log', 'Journal d’activité', 'Aktivitätsprotokoll')), refresh)
  const message = status()
  const note = hint(t('Up to ' + limit + ' recent events from the last 90 days. Times are local.',
    'Les ' + limit + ' derniers événements sur 90 jours, en heure locale.',
    'Bis zu ' + limit + ' Einträge der letzten 90 Tage in Ortszeit.'))
  const list = node('ol', '', 'admin-events')
  const date = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'medium' })
  for (const entry of events) {
    const row = node('li')
    const when = node('time', date.format(new Date(entry.time)))
    when.dateTime = entry.time
    const details = [entry.username]
    if (entry.event === 'inference') details.push(taskName(entry.task), entry.model, entry.ms + ' ms',
      entry.result === 'ok' ? 'OK' : t('Failed', 'Échec', 'Fehlgeschlagen'))
    row.append(node('strong', labels[entry.event] ?? entry.event), when)
    if (details.some(Boolean)) row.append(node('span', details.filter(Boolean).join(' · ')))
    list.append(row)
  }
  if (!events.length) list.append(node('li', t('No events yet.', 'Aucun événement.', 'Noch keine Einträge.')))
  panel.replaceChildren(header, note, message, list)
}

async function api(path, body) {
  const response = await account.request('./api/admin/' + path, {
    cache: 'no-store', signal: AbortSignal.timeout(path === 'costs' ? 25000 : body && path === 'models' ? 45000 : 12000),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(), { status: response.status, code: data.code })
  return data
}

function adminPreferences() {
  const key = account.key('piece-of-cake:device:v1')
  let settings = {}
  try { settings = JSON.parse(localStorage.getItem(key)) || {} } catch { /* Optional preferences. */ }
  const language = Object.hasOwn(languages, settings.language) ? settings.language : 'en'
  setPreferences({ language })
  const selector = dropdown(languageLabel(), Object.entries(languages))
  selector.value = language
  const theme = document.querySelector('#theme')
  document.querySelector('#preferences').replaceWith(selector)
  function applyTheme() {
    document.documentElement.classList.toggle('dark', !!settings.dark)
    theme.setAttribute('aria-pressed', !!settings.dark)
  }
  applyTheme()
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ language: selector.value, dark: !!settings.dark }))
      return true
    } catch { return false }
  }
  selector.onchange = () => {
    if (!save()) { selector.value = language; return }
    document.cookie = 'CakeLanguage=' + selector.value + '; Path=' + new URL('.', location.href).pathname + '; Max-Age=31536000; SameSite=Lax; Secure'
    location.reload()
  }
  theme.onclick = () => {
    settings.dark = !settings.dark
    applyTheme()
    save()
  }
}

export function setupAdmin() {
  const root = document.querySelector('#admin-panel')
  const stats = root.querySelector('#statistics')
  const logout = document.querySelector('#sign-out')
  document.body.classList.add('administrator')
  document.querySelector('main').replaceChildren(root)
  document.querySelectorAll('nav, dialog, #notice, #pull-refresh, #cake-mark, #storage-warning, #sync-status').forEach(el => el.remove())
  document.querySelector('#reload-site').onclick = () => location.reload()
  const heading = node('header', '', 'row')
  heading.append(logout)
  logout.className = 'secondary'
  logout.hidden = false
  root.prepend(heading)
  adminPreferences()
  const title = node('h1', t('Administration', 'Administration', 'Verwaltung'))
  title.id = 'admin-title'
  heading.prepend(title)
  const loadStats = setupStatistics(stats)
  const tabs = node('div', '', 'admin-tabs')
  tabs.setAttribute('role', 'tablist')
  tabs.setAttribute('aria-labelledby', title.id)
  root.insertBefore(tabs, stats)
  const views = [
    ['statistics', t('Stats', 'Stats', 'Statistik')],
    ['costs', t('Costs', 'Coûts', 'Kosten'), (panel, api, data) => showCosts(panel, api, data, taskName)],
    ['accounts', t('Accounts', 'Comptes', 'Konten'), accountManager],
    ['models', t('Models', 'Modèles', 'Modelle'), modelEditor],
    ['prompts', t('Prompts', 'Prompts', 'Prompts'), showPrompts],
    ['logs', t('Logs', 'Journal', 'Logs'), showLogs]
  ]
  const panels = new Map()
  async function select(key, tab, render) {
    const panel = panels.get(key)
    for (const other of tabs.children) {
      other.setAttribute('aria-selected', other === tab)
      other.tabIndex = other === tab ? 0 : -1
    }
    for (const other of panels.values()) other.hidden = other !== panel
    document.title = tab.textContent + ' · ' + title.textContent + ' · Piece of Cake'
    if (key === 'statistics') return loadStats()
    // Keep unsaved form edits while navigating. Always re-read the logs and
    // effective prompts, which may have changed after a model update.
    if (panel.querySelector('form') || panel.getAttribute('aria-busy') === 'true') return
    panel.setAttribute('aria-busy', 'true')
    panel.replaceChildren(hint(t('Loading…', 'Chargement…', 'Wird geladen…')))
    try { render(panel, api, await api(key)) }
    catch (error) { panel.replaceChildren(hint(failure(error))) }
    finally { panel.removeAttribute('aria-busy') }
  }
  for (const [key, name, render] of views) {
    const panel = key === 'statistics' ? stats : node('div', '', 'admin-view')
    if (panel !== stats) {
      panel.id = 'admin-' + key
      root.append(panel)
    }
    const tab = button(name, '', () => {
      history.replaceState(null, '', '#' + key)
      void select(key, tab, render)
    })
    tab.id = panel.id + '-tab'
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-controls', panel.id)
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', tab.id)
    tabs.append(tab)
    panels.set(key, panel)
  }
  tabs.onkeydown = event => {
    const { target, key } = event
    const next = {
      ArrowRight: target.nextElementSibling || tabs.firstElementChild,
      ArrowLeft: target.previousElementSibling || tabs.lastElementChild,
      Home: tabs.firstElementChild, End: tabs.lastElementChild
    }[key]
    if (next) { event.preventDefault(); next.focus(); next.click() }
  }
  const cake = document.querySelector('#show-stats')
  cake.hidden = false
  cake.onclick = () => tabs.firstElementChild.click()
  root.hidden = false
  const active = views.findIndex(([key]) => location.hash === '#' + key)
  tabs.children[Math.max(0, active)].click()
}

