// Renders favorites and pantry lists and handles saving items and marking staples as running low.
import { t } from './i18n.js'
import { collectionKey, hasItem, toggleItem, runningLow } from './collections.js'
import { ingredientInput } from './ingredient-display.js'

const symbols = { favorites: 'star', pantry: 'jar' }
const titles = () => ({
  favorites: t('Favorites', 'Favoris', 'Favoriten'),
  pantry: t('Pantry', 'Garde-manger', 'Vorrat')
})
const label = (list, active) => list === 'favorites'
  ? active ? t('Remove from favorites', 'Retirer des favoris', 'Aus Favoriten entfernen')
    : t('Add to favorites', 'Ajouter aux favoris', 'Zu Favoriten hinzufügen')
  : active ? t('Remove from pantry', 'Retirer du garde-manger', 'Aus Vorrat entfernen')
    : t('Add to pantry', 'Ajouter au garde-manger', 'Zum Vorrat hinzufügen')

export function setupCollections({ state, commit, element, button, display, lineLabel, notify, addGroceries }) {
  const section = document.querySelector('#saved-items')
  const find = selector => section.querySelector(selector)
  const form = find('#collection-add')
  const list = find('#collection-list')
  const empty = find('#collection-empty')
  let current
  let selected = {}
  function refresh() {
    for (const name of Object.keys(symbols)) selected[name] = new Set(state()[name].map(collectionKey))
  }
  refresh()

  function update(control) {
    const { list, key, item } = control.dataset
    const saved = selected[list].has(key)
    control.setAttribute('aria-pressed', String(saved))
    control.title = label(list, saved)
    control.setAttribute('aria-label', control.title + ' · ' + item)
  }

  function change(name, line) {
    const items = toggleItem(state()[name], line)
    if (!commit({ [name]: items })) return false
    refresh()
    // A product can appear twice in a recipe or a shopping list.
    for (const control of document.querySelectorAll('.save-item')) update(control)
    return true
  }

  function saveButton(name, line, key) {
    const control = button('', symbols[name], () => {
      if (!change(name, line)) return
      const saved = selected[name].has(key)
      const action = saved ? t('Saved to ', 'Ajouté à ', 'Gespeichert in ') : t('Removed from ', 'Retiré de ', 'Entfernt aus ')
      notify(action + titles()[name])
    }, 'icon-button save-item')
    Object.assign(control.dataset, { list: name, key, item: display(line) })
    update(control)
    return control
  }

  function actions(line, ...others) {
    const key = collectionKey(line)
    const group = element('div', 'item-actions')
    group.append(saveButton('favorites', line, key), saveButton('pantry', line, key), ...others)
    return group
  }

  form.onsubmit = event => {
    event.preventDefault()
    const line = ingredientInput(form.elements.line.value.trim())
    if (!line) return
    if (hasItem(state()[current], line)) {
      notify(t('Already in this list', 'Cet article est déjà dans la liste', 'Schon auf dieser Liste'))
    } else {
      if (!change(current, line)) return
      render(current)
    }
    form.reset()
    form.elements.line.focus()
  }

  function render(name) {
    if (name !== current) form.reset()
    current = name
    const pantry = name === 'pantry'
    const items = state()[name]
    find('#collection-title').textContent = titles()[name]
    find('#collection-intro').textContent = pantry
      ? t('Keep your staples here. Choose “Running low” to put one on your grocery list.',
          'Gardez vos produits de base ici. Sélectionnez « Presque épuisé » pour en ajouter un à votre liste d’épicerie.',
          'Deine Grundzutaten für zu Hause. Mit „Wird knapp“ setzt du einen Artikel auf die Einkaufsliste.')
      : t('Keep the items you often forget here, ready to add to your grocery list.',
          'Gardez ici les articles que vous oubliez souvent pour les ajouter à votre liste d’épicerie.',
          'Merke dir Artikel, die du oft vergisst, und setze sie bei Bedarf auf die Einkaufsliste.')
    form.elements.line.placeholder = pantry
      ? t('e.g. Olive oil', 'Ex. Huile d’olive', 'z. B. Olivenöl')
      : t('e.g. Lemons', 'Ex. Citrons', 'z. B. Zitronen')
    empty.hidden = !!items.length
    empty.querySelector('use').setAttribute('href', '#' + symbols[name])
    empty.querySelector('h2').textContent = pantry
      ? t('Your pantry is empty', 'Votre garde-manger est vide', 'Dein Vorrat ist leer')
      : t('No favorites yet', 'Aucun favori pour le moment', 'Noch keine Favoriten')
    empty.querySelector('p').textContent = pantry
      ? t('Enter a staple above or tap the jar beside an ingredient.', 'Ajoutez un produit ci-dessus ou touchez le pot à côté d’un ingrédient.', 'Gib oben einen Artikel ein oder tippe auf das Glas neben einer Zutat.')
      : t('Enter an item above or tap the star beside an ingredient.', 'Ajoutez un article ci-dessus ou touchez l’étoile à côté d’un ingrédient.', 'Gib oben einen Artikel ein oder tippe auf den Stern neben einer Zutat.')
    list.replaceChildren()
    const shopping = new Set(state().groceries.filter(item => !item.checked).map(item => collectionKey(item.name)))
    for (const [index, line] of items.entries()) {
      const row = element('li', 'row collection-item')
      const key = collectionKey(line)
      const other = pantry ? 'favorites' : 'pantry'
      const text = pantry ? t('Running low', 'Presque épuisé', 'Wird knapp') : t('Add to list', 'Ajouter à la liste', 'Auf die Liste')
      const add = button(text, 'basket', () => {
        if (addGroceries(runningLow(state().groceries, line))) mark(true)
      }, 'secondary restock', text)
      // Keep the action label stable and use the check mark to signal success.
      function mark(added) {
        add.classList.toggle('on-list', added)
        add.querySelector('use').setAttribute('href', added ? '#tick' : '#basket')
        add.title = added ? t('On grocery list', 'Sur la liste d’épicerie', 'Auf der Einkaufsliste') : text
        add.setAttribute('aria-description', display(line) + (added ? ' · ' + add.title : ''))
      }
      mark(shopping.has(key))
      const remove = button(label(name, true) + ' · ' + display(line), 'cross', () => {
        if (!change(name, line)) return
        render(name)
        const next = list.children[index] ?? list.lastElementChild
        if (next) next.querySelector('.remove-saved').focus()
        else form.elements.line.focus()
      }, 'icon-button remove-saved')
      row.append(saveButton(other, line, key), lineLabel(line), add, remove)
      list.append(row)
    }
  }
  return { actions, render, titles, refresh }
}
