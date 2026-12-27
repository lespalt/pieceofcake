// Coordinates navigation, rendering and data updates across the cookbook and shopping screens.
import { aisles, localize, lookup, searchIngredients, substitute } from './ingredients.js'
import { ingredientInput, ingredientLabel, ingredientParts } from './ingredient-display.js'
import { renderDiagram } from './diagram.js'
import { loadMedia, deleteMedia } from './media.js'
import { readKitchen, addItem, chosen, grocerySource, makeRecipe, sourceParts, swapIngredient, unlinkChangedLines } from './model.js'
import { scaleIngredient } from './units.js'
import { setupServings } from './servings.js'
import { setupRecipeEditor, recipeSource } from './recipe-editor.js'
import { t, setPreferences, aisleLabel, yieldLabel } from './i18n.js'
import { renderDirections } from './directions.js'
import { createTranslationJobs, savedTranslation, unchangedText } from './translations.js'
import { setupCollections } from './collection-view.js'
import { setupImporter, recipeService } from './importer.js'
import { createCoverJobs } from './cover-jobs.js'
import { accountSync } from './account-sync.js'
import { activity } from './activity.js'
import { account, hosted } from './session.js'
import { setupPullRefresh } from './pull-refresh.js'

const find = selector => document.querySelector(selector)
const storageKey = hosted ? account.key('piece-of-cake:device:v1') : 'piece-of-cake:v1'
const warning = find('#storage-warning')
const theme = find('#theme')
const settings = find('#settings')
const dictionary = language => language === 'fr' ? 'ca' : language
const languageTag = language => language === 'fr' ? 'fr-CA' : language
const stores = {
  ca: ['Maxi', 'Super C', 'IGA'],
  de: ['REWE', 'dm', 'EDEKA', 'Feneberg']
}
const logos = {
  Maxi: new URL('./assets/stores/maxi.svg', import.meta.url),
  'Super C': new URL('./assets/stores/super-c.jpg', import.meta.url),
  IGA: new URL('./assets/stores/iga.svg', import.meta.url),
  REWE: new URL('./assets/stores/rewe.svg', import.meta.url),
  dm: new URL('./assets/stores/dm.svg', import.meta.url),
  EDEKA: new URL('./assets/stores/edeka.svg', import.meta.url),
  Feneberg: new URL('./assets/stores/feneberg.svg', import.meta.url)
}
let selectedStore = ''
let data = readKitchen()
let activeRecipe
let storageError = false

try {
  const saved = JSON.parse(localStorage.getItem(storageKey))
  if (saved) {
    data = readKitchen(saved)
    if (!hosted && saved.recipes.some(recipe => !recipe.id)) localStorage.setItem(storageKey, JSON.stringify(data))
  }
} catch {
  storageError = true
}
setPreferences(data)
const trackView = activity({ request: account.request, reloaded: performance.getEntriesByType('navigation')[0]?.type === 'reload' }).track
find('#reload-site').onclick = () => location.reload()
if (storageError) warning.textContent = t(
  'Could not load your saved cookbook. Changes are disabled to protect existing data.',
  'Impossible de charger votre livre de recettes. Les modifications sont désactivées pour protéger vos données.'
)

const sync = hosted && accountSync({
  busy: () => !!document.querySelector('dialog[open]'),
  apply(kitchen, copies) {
    if (account.signal.aborted) return
    data = readKitchen({ ...data, ...kitchen })
    collections.refresh()
    render()
    if (copies) notify(t('Two people changed a recipe. Both versions were kept.',
      'Deux personnes ont modifié une recette. Les deux versions sont conservées.',
      'Zwei Personen haben ein Rezept geändert. Beide Versionen wurden behalten.'))
  },
  status(state) {
    if (account.signal.aborted) return
    const node = find('#sync-status')
    node.textContent = ({
      saving: t('Saving…', 'Enregistrement…', 'Speichern…'),
      login: t('Sign in again to sync. Reload this tab.', 'Reconnectez-vous pour synchroniser. Rechargez cet onglet.', 'Zum Abgleichen diesen Tab neu laden und erneut anmelden.'),
      full: t('Cookbook too large to sync. Keep this tab open.', 'Livre trop volumineux. Gardez cet onglet ouvert.', 'Kochbuch zu groß. Diesen Tab geöffnet lassen.'),
      offline: t('Not synced yet. Keep this tab open while we retry.', 'Synchronisation en attente. Gardez cet onglet ouvert.', 'Noch nicht synchronisiert. Diesen Tab geöffnet lassen.')
    })[state] ?? ''
    node.hidden = !state
  }
})

function commit(changes) {
  const next = { ...data, ...changes }
  if (!storageError) {
    try {
      if (hosted) {
        const { region, language, units, dark } = next
        localStorage.setItem(storageKey, JSON.stringify({ region, language, units, dark }))
        sync.save(next)
      } else localStorage.setItem(storageKey, JSON.stringify(next))
      data = next
      warning.textContent = ''
      return true
    } catch {
      warning.textContent = t('Could not save your changes. Check the available storage in this browser.', 'Impossible d’enregistrer vos modifications. Vérifiez l’espace disponible dans ce navigateur.')
    }
  }
  return false
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  return node
}

function icon(id) {
  const image = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS(image.namespaceURI, 'use')
  image.setAttribute('aria-hidden', 'true')
  use.setAttribute('href', '#' + id)
  image.append(use)
  return image
}

function button(label, symbol, action, className = 'icon-button', text = '') {
  const node = element('button', className, text)
  node.type = 'button'
  node.setAttribute('aria-label', label)
  node.title = label
  if (symbol) node.prepend(icon(symbol))
  node.onclick = action
  return node
}

let noticeTimer
function notify(message, link = false) {
  const notice = find('#notice')
  notice.textContent = message
  if (link) {
    const view = element('a', '', t('View list', 'Voir la liste'))
    view.href = '#groceries'
    notice.append(view)
  }
  notice.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { notice.hidden = true }, 4000)
}

let loginLanguage
function applyPreferences() {
  if (hosted && data.language !== loginLanguage) {
    // The server-rendered sign-in screen cannot read device preferences.
    const path = new URL('.', location.href).pathname
    document.cookie = 'CakeLanguage=' + data.language + '; Path=' + path + '; Max-Age=31536000; SameSite=Lax; Secure'
    loginLanguage = data.language
  }
  document.documentElement.classList.toggle('dark', data.dark)
  theme.setAttribute('aria-pressed', data.dark)
  theme.title = data.dark ? t('Switch to light mode', 'Passer au mode clair') : t('Switch to dark mode', 'Passer au mode sombre')
  const systems = {
    original: t('As written', 'D’origine'), metric: t('Metric', 'Métrique'), cups: t('Cups & oz', 'Tasses et oz')
  }
  for (const control of document.querySelectorAll('.unit-button')) {
    control.replaceChildren(systems[data.units], icon('chevron'))
    control.setAttribute('aria-label', systems[data.units] + t(', change units', ', modifier les unités'))
  }
}

theme.onclick = () => {
  if (commit({ dark: !data.dark })) applyPreferences()
}
for (const control of document.querySelectorAll('#preferences, .unit-button')) {
  control.onclick = () => {
    const fields = settings.querySelector('form').elements
    fields.region.value = data.region
    fields.units.value = data.units
    fields.language.value = data.language
    settings.showModal()
  }
}
settings.querySelector('form').onsubmit = event => {
  event.preventDefault()
  const { region, units, language } = event.target.elements
  const countryChanged = data.region !== region.value
  settings.close()
  if (commit({
    region: region.value, units: units.value,
    language: language.value
  })) {
    if (countryChanged) selectedStore = ''
    find('#notice').hidden = true
    render()
  }
}
for (const close of document.querySelectorAll('.close')) {
  close.onclick = () => close.closest('dialog').close()
}

const opposite = () => data.region === 'de' ? 'ca' : 'de'
const display = line => ingredientLabel(line, data.language, data.units)
const parts = line => ingredientParts(line, data.language, data.units)
const titleOf = recipe => savedTranslation(recipe, data.language)?.name || recipe.name
const ingredientOf = (recipe, index, translated = savedTranslation(recipe, data.language)) =>
  recipe.swaps[index] || translated?.ingredients[index] || recipe.ingredients[index]
const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1)
function lineLabel(line, original) {
  const wrapper = element('span', 'line-label')
  const { name, amount } = parts(line)
  const primary = element('span', 'ingredient-value')
  primary.lang = languageTag(data.language)
  primary.append(element('span', 'ingredient-name', name))
  if (amount) primary.append(element('span', 'ingredient-amount', amount))
  wrapper.append(primary)
  if (original) wrapper.append(element('small', 'replaced', t('Instead of ', 'Au lieu de ') + display(original)))
  return wrapper
}

const collections = setupCollections({
  state: () => data, commit, element, button, display, lineLabel, notify,
  addGroceries(groceries) {
    if (!commit({ groceries })) return false
    selectedStore = ''
    notify(t('Added to grocery list', 'Article ajouté à votre liste d’épicerie'), true)
    return true
  }
})

function openSwap(original, replacement, update, factor = 1) {
  const dialog = find('#swap-editor')
  const form = dialog.querySelector('form')
  const input = form.elements.replacement
  const suggestions = lookup(original).substitutes
  let selected = replacement || ''
  const scaled = line => display(scaleIngredient(line, factor))
  find('#instead').textContent = t('Instead of ', 'Au lieu de ') + scaled(original)
  find('#ideas').replaceChildren()
  find('#ideas').hidden = !suggestions.length
  for (const choice of suggestions) {
    const name = localize(choice, dictionary(data.language))
    const idea = button(t('Try ', 'Essayer ') + name, '', () => {
      selected = substitute(original, name)
      input.value = scaled(selected)
      input.focus()
    }, 'secondary', capitalize(name))
    find('#ideas').append(idea)
  }
  input.value = selected ? scaled(selected) : ''
  find('#restore').hidden = !replacement
  function apply(value) {
    dialog.close()
    if (value !== (replacement || '') && update(value)) render()
  }
  form.onsubmit = event => {
    event.preventDefault()
    const value = input.value.trim()
    if (value === scaleIngredient(original, factor) || value === scaled(original)) return apply('')
    // Keep the unrounded quantity unless the cook typed a different one.
    apply(selected && value === scaled(selected) ? selected : scaleIngredient(ingredientInput(value), 1 / factor))
  }
  find('#restore').onclick = () => apply('')
  dialog.showModal()
}

// Release temporary photo URLs when leaving a view.
const objectUrls = new Set()
function releaseMedia() {
  for (const url of objectUrls) URL.revokeObjectURL(url)
  objectUrls.clear()
}

async function attachPhoto(container, id, alt) {
  const image = new Image()
  image.alt = alt
  image.loading = 'lazy'
  container.append(image)
  const blob = await loadMedia(id).catch(() => null)
  if (!image.isConnected) return
  if (!blob) return image.replaceWith(element('small', 'hint', t('Photo unavailable', 'Photo non disponible')))
  image.src = URL.createObjectURL(blob)
  objectUrls.add(image.src)
}


// Preserve the object held by an open editor and merge asynchronous results
// with the latest cookbook instead of replacing its other fields.
function saveBackground(recipe, changes) {
  const stored = hosted ? structuredClone(data) : JSON.parse(localStorage.getItem(storageKey))
  const entry = stored?.recipes.find(item => item.id === recipe.id)
  if (!entry || !unchangedText(entry, recipe)) return false
  const patch = changes(entry)
  if (!patch) return false
  Object.assign(entry, patch)
  if (hosted) sync.save(stored)
  else localStorage.setItem(storageKey, JSON.stringify(stored))
  Object.assign(recipe, patch)
  return true
}

const lookupRecipe = id => data.recipes.find(recipe => recipe.id === id)
const translations = createTranslationJobs({
  lookup: lookupRecipe,
  save(recipe, language, copy) {
    return saveBackground(recipe, current => ({
      translations: { ...current.translations, [language]: savedTranslation(current, language) || copy }
    }))
  },
  onChange(id, state, language) {
    // Do not tear down the current diagram or scroll position for other languages.
    if (language === data.language && lookupRecipe(id)) {
      if (activeRecipe?.id === id || !find('#recipes').hidden || !find('#groceries').hidden) render()
    } else if (activeRecipe?.id === id) showTranslationStatus(activeRecipe)
  }
})

function showTranslationStatus(recipe) {
  const note = find('#language-note')
  const state = translations.status(recipe.id)
  note.hidden = !state
  if (!state) note.textContent = ''
  else if (state === 'pending') {
    note.textContent = t('Saving translations…', 'Enregistrement des traductions…', 'Übersetzungen werden gespeichert…')
  } else if (savedTranslation(recipe, data.language)) {
    note.textContent = t('Some languages are unavailable. Completed translations are saved.',
      'Certaines langues sont indisponibles. Les traductions terminées sont enregistrées.',
      'Einige Sprachen fehlen. Fertige Übersetzungen sind gespeichert.')
  } else {
    note.textContent = state === 'limit'
      ? t('Translation limit reached. Showing the original.', 'Limite de traduction atteinte. Version originale affichée.', 'Übersetzungslimit erreicht. Das Original wird angezeigt.')
      : t('Translation unavailable. Showing the original.', 'Traduction indisponible. Version originale affichée.', 'Übersetzung nicht verfügbar. Das Original wird angezeigt.')
  }
}

const covers = createCoverJobs({
  lookup: lookupRecipe,
  save(recipe, photo) {
    return saveBackground(recipe, entry => !entry.photo && { photo, generatedPhoto: true, skipCover: false })
  },
  onChange(id) {
    const recipe = data.recipes.find(item => item.id === id)
    if (!recipe) return
    if (activeRecipe?.id === id) renderCover(find('.cover'), recipe, true)
    if (!find('#recipes').hidden) {
      const tile = Array.from(document.querySelectorAll('.thumbnail')).find(el => el.dataset.id === id)
      if (tile) renderCover(tile, recipe, false)
    }
  }
})

function renderCover(container, recipe, detail) {
  const state = covers.status(recipe.id)
  const pending = state === 'pending'
  container.replaceChildren()
  container.hidden = detail && !recipe.photo && !pending
  container.setAttribute('aria-busy', String(pending))
  if (recipe.photo) {
    attachPhoto(container, recipe.photo, detail ? titleOf(recipe) : '')
    if (recipe.generatedPhoto) {
      const badge = element('small', 'ai-photo', t('AI photo', 'Photo IA', 'KI-Foto'))
      badge.prepend(icon('spark'))
      container.append(badge)
    }
  } else if (pending) {
    const progress = element('span', 'cover-progress', t('Creating photo…', 'Création de la photo…', 'Foto wird erstellt…'))
    progress.setAttribute('role', 'status')
    progress.prepend(icon('spark'))
    container.append(progress)
  } else if (!detail) {
    const image = find('#recipes .art').cloneNode()
    image.className = 'fallback'
    container.append(image)
  }
  if (!detail) return
  const tools = find('#cover-tools')
  tools.hidden = true
  if (recipe.photo || pending) return
  if (state) tools.hidden = false
  else recipeService().then(enabled => {
    if (activeRecipe === recipe && !recipe.photo && !covers.status(recipe.id)) tools.hidden = !enabled
  })
  const action = find('#create-cover')
  action.querySelector('span').textContent = state
    ? t('Retry AI photo', 'Réessayer la photo IA', 'KI-Foto erneut erstellen')
    : t('Generate AI photo', 'Créer une photo avec l’IA', 'KI-Foto erstellen')
  action.onclick = () => covers.enqueue(recipe)
  const messages = {
    limit: t('Image service busy or daily limit reached.', 'Service occupé ou limite quotidienne atteinte.', 'Dienst belegt oder Tageslimit erreicht.'),
    failed: t('Photo unavailable. Your recipe is saved.', 'Photo indisponible. La recette est enregistrée.', 'Kein Foto verfügbar. Das Rezept ist gespeichert.'),
    unavailable: t('A server API key is required.', 'Une clé d’API est nécessaire sur le serveur.', 'Ein API-Schlüssel auf dem Server ist erforderlich.')
  }
  tools.querySelector('small').textContent = messages[state] || t('Uses OpenAI API credits', 'Utilise des crédits d’API OpenAI', 'Verwendet OpenAI-API-Guthaben')
}

const servings = setupServings()
function saveRecipe(previous, next, generate) {
  const recipes = data.recipes.filter(recipe => recipe !== previous)
  if (next) recipes.splice(previous ? data.recipes.indexOf(previous) : 0, 0, next)
  if (!commit({ recipes, groceries: unlinkChangedLines(data.groceries, previous, next) })) {
    throw new Error(warning.textContent)
  }
  const changed = !unchangedText(previous, next)
  if (previous) {
    if (changed) translations.cancel(previous.id)
    if (!generate || changed) covers.cancel(previous.id)
    if (changed || previous.facts?.yield !== next.facts?.yield) servings.clear(previous.id)
  }
  if (next && changed) void translations.enqueue(next, data.language)
  if (generate) covers.enqueue(next)
  const route = next ? '#recipe/' + next.id : '#recipes'
  if (location.hash === route) render()
  else location.hash = route
}

function requestDeletion(recipe) {
  const dialog = find('#delete-confirmation')
  const error = dialog.querySelector('[role=alert]')
  error.hidden = true
  const name = titleOf(recipe)
  find('#delete-title').textContent = t('Delete “' + name + '”?', 'Supprimer « ' + name + ' »?', '„' + name + '“ löschen?')
  if (hosted) find('#delete-description').textContent = t(
    'This removes the recipe for everyone who shares this cookbook. Items already on the grocery list will stay there.',
    'La recette sera supprimée pour toutes les personnes qui partagent ce livre. Les articles sur la liste d’épicerie y resteront.',
    'Das Rezept wird für alle im gemeinsamen Kochbuch gelöscht. Alles auf der Einkaufsliste bleibt erhalten.')
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault()
    try {
      saveRecipe(recipe, null)
    } catch (problem) {
      error.hidden = false
      error.textContent = problem.message
      return
    }
    dialog.close()
    find('#recipe-editor').close()
    if (recipe.photo && !data.recipes.some(other => other.photo === recipe.photo)) {
      deleteMedia(recipe.photo).catch(() => {})
    }
  }
  dialog.showModal()
}

const editRecipe = setupRecipeEditor(saveRecipe, recipeService, requestDeletion)

setupImporter(draft => editRecipe(null, draft))
find('#edit-recipe').onclick = () => editRecipe(activeRecipe)
function makeActiveRecipe(factor) {
  const groceries = makeRecipe(data.groceries, activeRecipe, factor)
  if (!commit({ groceries })) return
  selectedStore = ''
  showListLink()
  notify(t('Ingredients on your grocery list', 'Ingrédients ajoutés à votre liste d’épicerie'), true)
}

function showListLink() {
  find('#make-hint').textContent = t('Ingredients added. ', 'Ingrédients ajoutés. ')
  const link = element('a', '', t('View grocery list', 'Voir la liste d’épicerie'))
  link.href = '#groceries'
  find('#make-hint').append(link)
}

function renderRecipes() {
  const empty = !data.recipes.length
  find('#recipes').classList.toggle('empty', empty)
  find('#recipes-title').textContent = empty ? t('Your cookbook is empty', 'Votre livre de recettes est vide') : t('Recipes', 'Recettes')
  find('#recipes .add span').textContent = empty ? t('Add your first recipe', 'Ajouter votre première recette') : t('Add recipe', 'Ajouter une recette')
  const cards = find('.cards')
  cards.replaceChildren()
  for (const recipe of data.recipes) {
    const card = element('a', 'recipe-card')
    card.href = '#recipe/' + recipe.id
    const cover = element('div', 'thumbnail')
    cover.dataset.id = recipe.id
    renderCover(cover, recipe, false)
    const counts = [
      [recipe.ingredients.length, t('ingredient', 'ingrédient', 'Zutat'), t('ingredients', 'ingrédients', 'Zutaten')],
      [recipe.steps.length, t('step', 'étape', 'Schritt'), t('steps', 'étapes', 'Schritte')]
    ].filter(([count]) => count).map(([count, one, many]) => count + ' ' + (count === 1 ? one : many))
    card.append(cover, element('h2', '', titleOf(recipe)), element('p', 'hint', counts.join(' · ') || t('View recipe', 'Voir la recette')))
    const entry = element('article', 'cookbook-entry')
    const label = t('Delete recipe', 'Supprimer la recette', 'Rezept löschen') + ' · ' + titleOf(recipe)
    entry.append(card, button(label, 'trash', () => requestDeletion(recipe), 'icon-button delete-card'))
    cards.append(entry)
  }
}

function renderDetail(recipe) {
  const translation = savedTranslation(recipe, data.language)
  find('#recipe-title').textContent = titleOf(recipe)
  showTranslationStatus(recipe)
  const source = recipeSource(recipe.source)
  find('#source-link').hidden = !source
  if (source) find('#source-link').href = source
  renderCover(find('.cover'), recipe, true)
  servings.render(recipe, (factor, batch) => renderQuantities(recipe, translation, factor, batch))
}

function renderQuantities(recipe, translation, factor, amount) {
  const facts = find('#recipe-facts')
  const { prepMinutes, cookMinutes } = recipe.facts ?? {}
  const batch = yieldLabel(amount)
  facts.textContent = [
    batch && (factor === 1 ? batch : t('Original yield', 'Rendement d’origine', 'Originalmenge') + ' · ' + batch),
    prepMinutes > 0 && t('Prep ', 'Préparation ') + prepMinutes + ' min',
    cookMinutes > 0 && t('Cook ', 'Cuisson ') + cookMinutes + ' min'
  ].filter(Boolean).join(' · ')
  facts.hidden = !facts.textContent

  find('#make').onclick = () => makeActiveRecipe(factor)
  find('#make').hidden = find('#make-hint').hidden = !recipe.ingredients.length
  find('#make-hint').textContent = t('Adds the ingredients to your grocery list.', 'Les ingrédients seront ajoutés à votre liste d’épicerie.')
  const sources = new Set(data.groceries.flatMap(item => item.sources))
  if (recipe.ingredients.every((_, i) => sources.has(grocerySource(recipe, i, factor)))) showListLink()
  else if ([...sources].some(source => source.startsWith(recipe.id + '/'))) {
    find('#make-hint').textContent = t('Update the quantities on your grocery list.',
      'Mettre à jour les quantités sur votre liste d’épicerie.', 'Mengen auf deiner Einkaufsliste aktualisieren.')
  }
  const lines = find('#recipe-lines')
  lines.replaceChildren()
  const ingredients = []
  recipe.ingredients.forEach((original, i) => {
    const row = element('li', 'row')
    const line = scaleIngredient(chosen(recipe, i), factor)
    const shown = scaleIngredient(ingredientOf(recipe, i, translation ?? null), factor)
    ingredients.push(parts(shown))
    const swap = () => openSwap(original, recipe.swaps[i], replacement =>
      commit(swapIngredient(data, recipe, i, replacement)), factor)
    row.append(lineLabel(shown, recipe.swaps[i] && scaleIngredient(original, factor)), collections.actions(line,
      button(t('Swap ', 'Remplacer ') + display(shown), 'swap', swap, 'icon-button swap')))
    lines.append(row)
  })
  if (!lines.children.length) lines.append(element('li', 'hint', t('Edit this recipe to add ingredients.', 'Modifiez la recette pour ajouter des ingrédients.')))

  const steps = recipe.steps.filter(step => step.text)
  renderDirections(steps, data.language, data.units, texts => {
    if (recipe !== activeRecipe) return
    renderDiagram(recipe.ingredients, ingredients, steps, texts, data.language)
  }, { translation, factor, ingredients: recipe.ingredients })
}

const aisleFilter = find('#aisle-filter')
const itemForm = find('#item-editor form')
itemForm.elements.aisle.add(new Option('', ''))
function updateAisles() {
  for (const select of [aisleFilter, itemForm.elements.aisle]) {
    const value = select.value
    select.replaceChildren(select.options[0], ...aisles.map(aisle => new Option(aisleLabel(aisle), aisle)))
    select.value = value
  }
}

function openItem(item = null, name = '') {
  const dialog = find('#item-editor')
  const input = itemForm.elements.namedItem('item')
  const aisle = itemForm.elements.aisle
  const store = itemForm.elements.store
  store.replaceChildren(new Option(t('Any store', 'Tous les magasins'), ''))
  for (const country of [data.region, opposite()]) {
    for (const retailer of stores[country]) store.add(new Option(retailer))
  }
  store.value = item ? item.store || '' : selectedStore
  find('#item-title').textContent = item ? t('Edit item', 'Modifier l’article') : t('Add item', 'Ajouter un article')
  itemForm.querySelector('[type=submit]').textContent = item ? t('Save item', 'Enregistrer') : t('Add item', 'Ajouter un article')
  find('#delete-item').hidden = !item
  const original = item ? display(item.name) : name
  input.value = original
  aisle.value = item?.aisle || ''
  input.oninput = () => {
    const automatic = t('Automatic', 'Automatique')
    aisle.options[0].text = input.value.trim() ? automatic + ' · ' + aisleLabel(lookup(input.value).aisle) : automatic
  }
  input.oninput()

  function finish(groceries) {
    dialog.close()
    if (!commit({ groceries })) return
    if (location.hash === '#groceries') renderGroceries()
    else notify(t('Added to grocery list', 'Article ajouté à votre liste d’épicerie'), true)
  }
  find('#delete-item').onclick = () => finish(data.groceries.filter(entry => entry !== item))
  itemForm.onsubmit = event => {
    event.preventDefault()
    const value = input.value.trim()
    if (!item) return finish(addItem(data.groceries, ingredientInput(value), aisle.value, null, store.value))
    const edited = value === original ? item : { name: ingredientInput(value), checked: item.checked, manual: true, sources: [] }
    finish(data.groceries.map(entry => entry === item ? { ...edited, aisle: aisle.value, store: store.value } : entry))
  }
  dialog.showModal()
}

find('#groceries .add').onclick = () => openItem()
function visibleItems() {
  return data.groceries.filter(item => !selectedStore || item.store === selectedStore)
}
find('#clear').onclick = () => {
  const checked = visibleItems().filter(entry => entry.checked)
  const remaining = data.groceries.filter(entry => !checked.includes(entry))
  if (commit({ groceries: remaining })) renderGroceries()
}
function updateProgress() {
  const visible = visibleItems()
  const checked = visible.filter(item => item.checked).length
  const count = checked + (checked > 1 ? ' articles cochés' : ' article coché')
  find('#progress').textContent = t(checked + ' of ' + visible.length + ' checked', count + ' sur ' + visible.length,
    checked + ' von ' + visible.length + ' abgehakt')
  find('#clear').hidden = !checked
}

function groceryRow(item) {
  const row = element('li', 'grocery row')
  const label = element('label')
  const check = element('input')
  check.type = 'checkbox'
  check.checked = item.checked
  // Keep the original as the grocery key, including for previously added items.
  let shown = item.name
  for (const source of item.sources) {
    const { id, index, factor } = sourceParts(source)
    const recipe = data.recipes.find(recipe => recipe.id === id)
    if (recipe?.translations?.[data.language] && recipe.ingredients[index] &&
        scaleIngredient(chosen(recipe, index), factor) === item.name) {
      shown = scaleIngredient(ingredientOf(recipe, index), factor)
      break
    }
  }
  check.setAttribute('aria-label', display(shown))
  check.onchange = () => {
    item.checked = check.checked
    if (!commit({ groceries: data.groceries })) check.checked = item.checked = !check.checked
    updateProgress()
  }
  const description = lineLabel(shown, item.original)
  if (item.store && !selectedStore) description.append(element('small', 'retailer', item.store))
  label.append(check, description)
  const swap = () => openSwap(item.original || item.name, item.original && item.name, replacement => {
    const original = item.original || item.name
    const next = {
      name: replacement || original, original: replacement ? original : '',
      checked: false, manual: true, sources: [], store: item.store
    }
    return commit({ groceries: data.groceries.map(entry => entry === item ? next : entry) })
  })
  row.append(label, collections.actions(item.name,
    button(t('Swap ', 'Remplacer ') + display(shown), 'swap', swap),
    button(t('Edit ', 'Modifier ') + display(shown), 'edit', () => openItem(item))))
  return row
}

function renderGroceries() {
  const empty = !data.groceries.length
  find('#groceries').classList.toggle('empty', empty)
  find('#groceries-title').textContent = empty ? t('Your grocery list is empty', 'Votre liste d’épicerie est vide') : t('Grocery list', 'Liste d’épicerie')
  const filters = find('#stores')
  filters.replaceChildren()
  for (const store of ['', ...stores[data.region]]) {
    const filter = button(store || t('All stores', 'Tous les magasins'), '', () => {
      selectedStore = store
      renderGroceries()
      filters.querySelector('[aria-pressed=true]').focus({ preventScroll: true })
    }, 'store')
    if (store) {
      const logo = new Image()
      logo.src = logos[store].href
      logo.alt = store
      filter.append(logo)
    } else {
      filter.append(element('span', 'store-list-label', t('All stores', 'Tous')),
        element('span', 'store-list-short', t('All', 'Tous', 'Alle')))
    }
    filter.setAttribute('aria-pressed', store === selectedStore)
    filters.append(filter)
  }
  const visible = visibleItems()
  find('.list-tools').hidden = !visible.length
  const groups = new Map(aisles.map(aisle => [aisle, []]))
  for (const item of visible) {
    const group = groups.get(item.aisle || lookup(item.name).aisle) ?? groups.get('Other')
    group.push(item)
  }
  const target = find('#aisles')
  target.replaceChildren()
  if (!empty && !visible.length) {
    target.append(element('p', 'hint', t(
      'No items for ' + selectedStore + ' yet. Add an item here or choose a preferred store when editing an item.',
      'Aucun article pour ' + selectedStore + '. Ajoutez un article ici ou choisissez ce magasin en modifiant un article.',
      'Noch keine Artikel für ' + selectedStore + '. Füge einen Artikel hinzu oder wähle das Geschäft beim Bearbeiten aus.'
    )))
  }
  for (const [aisle, items] of groups) {
    if (!items.length) continue
    const list = element('ul', 'aisle-list')
    list.append(...items.map(groceryRow))
    target.append(element('h2', '', aisleLabel(aisle)), list)
  }
  updateProgress()
}

function renderGuide() {
  const results = find('#results')
  const languages = [data.language, ...['en', 'fr', 'de'].filter(l => l !== data.language)]
  const names = { en: 'English', fr: 'Français', de: 'Deutsch' }
  const main = dictionary(data.language)
  const entries = searchIngredients(find('#query').value)
    .filter(info => !aisleFilter.value || info.aisle === aisleFilter.value)
    .sort((a, b) => a[main].localeCompare(b[main], languageTag(data.language)))
  results.replaceChildren()
  if (!entries.length) {
    results.append(element('p', 'hint', t('No matching ingredients. Try another name or aisle.', 'Aucun ingrédient trouvé. Essayez un autre nom ou une autre allée.')))
    return
  }
  const header = element('div', 'guide-row guide-header')
  for (const language of languages) header.append(element('span', '', names[language]))
  header.append(element('span', '', t('Aisle', 'Allée')))
  results.append(header)
  for (const entry of entries) {
    const row = element('div', 'guide-row')
    const name = capitalize(entry[main])
    for (const [i, language] of languages.entries()) {
      const term = element(i ? 'span' : 'strong', i ? 'translation' : 'name', capitalize(entry[dictionary(language)]))
      term.lang = languageTag(language)
      term.dataset.lang = language.toUpperCase()
      row.append(term)
    }
    row.append(element('span', 'shelf', aisleLabel(entry.aisle)), collections.actions(entry[main],
      button(t('Add ', 'Ajouter ') + name + t(' to grocery list', ' à la liste d’épicerie'), 'plus', () => openItem(null, entry[main]))))
    if (entry.substitutes.length) {
      const choices = entry.substitutes.map(choice => localize(choice, dictionary(data.language)))
      const substitutions = t('Try ', choices.length === 1 ? 'Substitut possible · ' : 'Substituts possibles · ', 'Alternativen · ')
      row.append(element('small', 'suggestions', substitutions + choices.join(t(' or ', ' ou '))))
    }
    results.append(row)
  }
}
find('#query').oninput = aisleFilter.onchange = renderGuide

function render(navigation = false) {
  if (account.signal.aborted) return
  releaseMedia()
  setPreferences(data)
  updateAisles()
  applyPreferences()
  const [route, id] = location.hash.slice(1).split('/')
  activeRecipe = route === 'recipe' && data.recipes.find(recipe => recipe.id === id)
  const saved = ['favorites', 'pantry'].includes(route)
  const page = activeRecipe ? 'detail' : saved ? 'saved-items' : ['ingredients', 'groceries'].includes(route) ? route : 'recipes'
  if (navigation) void trackView(activeRecipe ? 'recipe' : saved ? route : page)
  const titles = {
    ingredients: t('Ingredient guide', 'Guide des ingrédients'), recipes: t('Recipes', 'Recettes'),
    groceries: t('Grocery list', 'Liste d’épicerie'), detail: activeRecipe ? titleOf(activeRecipe) : '',
    'saved-items': collections.titles()[route]
  }
  document.title = titles[page] + ' · Piece of Cake'
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + (activeRecipe ? 'recipes' : saved ? route : page)) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  for (const section of document.querySelectorAll('main > section')) section.hidden = section.id !== page
  if (activeRecipe) renderDetail(activeRecipe)
  else if (saved) collections.render(route)
  else if (page === 'groceries') renderGroceries()
  else if (page === 'ingredients') renderGuide()
  else renderRecipes()
}

window.addEventListener('hashchange', () => {
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  find('#notice').hidden = true
  render(true)
  window.scrollTo(0, 0)
}, { signal: account.signal })

async function openCookbook() {
  const main = find('main')
  main.hidden = true
  find('.masthead').inert = true
  try {
    const kitchen = await sync.start()
    if (account.signal.aborted) return
    find('#account-name').textContent = account.username
    find('#account-bar').hidden = false
    data = readKitchen({ ...data, ...kitchen })
    collections.refresh()
    find('#sign-out').hidden = false
    find('#logout').onsubmit = event => {
      if (sync.pending()) {
        event.preventDefault()
        notify(t('Wait for changes to sync before signing out.', 'Attendez la synchronisation avant de vous déconnecter.', 'Vor dem Abmelden die Synchronisierung abwarten.'))
      } else translations.clear()
    }
    render(true)
    void translations.resume()
    main.hidden = false
    find('.masthead').inert = false
    setupPullRefresh(sync.refresh)
    const refresh = () => { if (!document.hidden) void sync.sync() }
    const timer = setInterval(refresh, 12000)
    const { signal } = account
    signal.addEventListener('abort', () => clearInterval(timer))
    document.addEventListener('visibilitychange', refresh, { signal })
    window.addEventListener('online', refresh, { signal })
    window.addEventListener('beforeunload', event => {
      if (sync.pending()) { event.preventDefault(); event.returnValue = true }
    }, { signal })
    refresh()
  } catch {
    if (account.signal.aborted) return
    warning.textContent = t('Could not open your cookbook. Reload to try again.',
      'Impossible d’ouvrir votre livre. Rechargez la page pour réessayer.',
      'Dein Kochbuch konnte nicht geöffnet werden. Bitte neu laden.')
  }
}

if (hosted) void openCookbook()
else {
  render(true)
  void translations.resume()
  setupPullRefresh(() => {
    if (storageError) return 'offline'
    const saved = JSON.parse(localStorage.getItem(storageKey))
    if (!saved) return 'current'
    if (!Array.isArray(saved.recipes)) return 'offline'
    const next = readKitchen(saved)
    if (JSON.stringify(next) === JSON.stringify(data)) return 'current'
    data = next
    collections.refresh()
    render()
    return 'updated'
  })
}
