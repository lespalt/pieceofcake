// Tracks serving counts per recipe in this tab and calculates the quantity multiplier.
import { t } from './i18n.js'

// A recipe may yield a range, a pan or a number of pieces. Only treat a
// single number or an explicit serving count as the original headcount.
export function servingCount(value) {
  const match = String(value ?? '').trim().match(
    /^(?:(?:serves?|servings?|yield|portions?|portionen|pour|für|personen|personnes?)\s*:?\s*)?(\d{1,4})(?:\s+(?:servings?|portions?|portionen|people|persons?|personnes?|personen|pers\.?))?$/iu
  )
  return Number(match?.[1]) || null
}

export function setupServings() {
// Serving adjustments stay in this tab and leave the saved recipe unchanged.
  const selections = new Map()
  const find = id => document.getElementById(id)
  const dialog = find('serving-dialog')
  const form = dialog.querySelector('form')
  const input = find('servings')
  const set = find('set-servings')
  const less = find('decrease-servings')
  const more = find('increase-servings')
  const reset = find('reset-servings')

  function render(recipe, onChange) {
    const amount = recipe.facts?.yield
    const stated = servingCount(amount)
    const selection = selections.get(recipe.id)
    const previous = selection?.amount === amount ? selection : null
    let original = stated ?? previous?.original
    let count = previous?.count ?? original
    const empty = !recipe.ingredients.length && !recipe.steps.length
    find('serving-controls').hidden = empty

    function update() {
      set.hidden = !!original
      find('serving-adjuster').hidden = !original
      const changed = count !== original
      find('serving-note').hidden = !changed
      reset.hidden = !original || (!changed && !!stated)
      reset.textContent = t('Reset', 'Réinitialiser', 'Zurücksetzen') + (changed ? ' (' + original + ')' : '')
      less.disabled = count <= Number(input.min)
      more.disabled = count >= Number(input.max)
      if (count !== input.valueAsNumber) input.value = count ?? ''
      if (original && (!stated || changed)) selections.set(recipe.id, { amount, original, count })
      else selections.delete(recipe.id)
      onChange(original ? count / original : 1, empty || !stated ? amount : '')
    }

    set.onclick = () => {
      form.reset()
      dialog.showModal()
    }
    form.onsubmit = event => {
      event.preventDefault()
      original = form.elements.original.valueAsNumber
      count = form.elements.desired.valueAsNumber
      dialog.close()
      update()
      input.focus()
    }
    reset.onclick = () => {
      original = count = stated
      update()
      if (stated) input.focus()
      else set.focus()
    }
    less.onclick = () => { count--; update() }
    more.onclick = () => { count++; update() }
    input.oninput = () => {
      if (!input.validity.valid) return
      count = input.valueAsNumber
      update()
    }
    input.onblur = () => { input.value = count ?? '' }
    update()
  }
  return { render, clear: id => selections.delete(id) }
}
