// Edits recipes and photos while preserving links between ingredients and unchanged steps.
import { saveMedia, loadMedia, deleteMedia } from './media.js'
import { newId, retainSwaps } from './model.js'
import { language, t } from './i18n.js'
import { ingredientInput, ingredientLabel } from './ingredient-display.js'
import { unchangedText } from './translations.js'

// Keep the exact written amounts behind localized, name-first editor lines.
// Match by label rather than position so a deleted line doesn't shift a mapping.
export function editableLines(lines, language) {
  const labels = lines.map(line => ingredientLabel(line, language))
  return {
    text: labels.join('\n'),
    read(value) {
      const positions = new Map()
      const edited = value.split('\n').map(line => line.trim()).filter(Boolean)
      const ingredients = edited.map((line, index) => {
        const previous = labels.findIndex((label, i) => line === label && !positions.has(i))
        if (previous < 0) return ingredientInput(line)
        positions.set(previous, index)
        return lines[previous]
      })
      // A quantity-only edit keeps a diagram link if the ingredient is
      // unambiguous. Exact matches above always take priority.
      const names = labels.map(label => label.split(' — ')[0])
      const newNames = edited.map(label => label.split(' — ')[0])
      newNames.forEach((name, index) => {
        const previous = names.indexOf(name)
        if (previous >= 0 && names.lastIndexOf(name) === previous &&
            newNames.indexOf(name) === newNames.lastIndexOf(name)) positions.set(previous, index)
      })
      return { ingredients, positions }
    }
  }
}

// Resolve saved links after the editor has removed blank or deleted rows.
// Rewritten steps lose their previous translations and inferred associations.
export function editedSteps(rows, positions) {
  const steps = []
  const remap = new Map()
  for (const { value, original, index } of rows) {
    const text = value.trim()
    if (!text) continue
    const step = original?.text === text ? { ...original } : { text }
    if (step.ingredientIndexes) {
      step.ingredientIndexes = step.ingredientIndexes.filter(i => positions.has(i)).map(i => positions.get(i))
      if (!step.ingredientIndexes.length) delete step.ingredientIndexes
    }
    if (step.inputSteps) {
      if (step.inputSteps.every(i => remap.has(i))) step.inputSteps = step.inputSteps.map(i => remap.get(i))
      else delete step.inputSteps
    }
    if (index != null && original?.text === text) remap.set(index, steps.length)
    steps.push(step)
  }
  return steps
}

export function recipeSource(value) {
  if (value == null || value === '') return ''
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text) return ''
  if (!/^https?:\/\/[^/\\\s?#]/i.test(text)) return null
  try {
    const url = new URL(text)
    return url.username || url.password ? null : url.href
  } catch {
    return null
  }
}

// Removing a stale photo must not undo a recipe that was successfully saved.
const cleanup = id => deleteMedia(id).catch(() => {})

export function setupRecipeEditor(onSave, service, requestDeletion) {
  const dialog = document.querySelector('#recipe-editor')
  const find = selector => dialog.querySelector(selector)
  const form = find('form')
  const fields = form.elements
  const picker = find('#photo')
  const coverOption = find('#cover-option')
  const generate = fields.generateCover
  const source = fields.namedItem('source')
  const preview = find('.photo-preview')
  const steps = find('#steps')
  const originals = new WeakMap()
  const error = find('[role=alert]')
  const submit = find('[type=submit]')
  let editing, photo, previewUrl, referenceUrl, lines, busy = false
  let canGenerate = false, photoTouched = false

  const sourceMessage = () => t('Enter a full source link beginning with https:// or http://.',
    'Entrez le lien complet de la recette en commençant par https:// ou http://.')
  source.oninvalid = () => { error.textContent = sourceMessage() }
  source.oninput = () => {
    if (error.textContent === sourceMessage()) error.textContent = ''
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    previewUrl = null
    preview.replaceChildren()
  }

  async function setPhoto(value) {
    clearPreview()
    photo = value
    coverOption.hidden = !canGenerate || !!photo
    preview.hidden = !photo
    find('#remove-photo').hidden = !photo
    find('#choose-photo span').textContent = photo ? t('Change photo', 'Changer la photo') : t('Add photo', 'Ajouter une photo')
    if (!photo) return
    const file = value instanceof File ? value : await loadMedia(value).catch(() => null)
    if (value !== photo) return
    const image = new Image()
    image.alt = t('Recipe preview', 'Aperçu de la recette')
    image.onerror = () => {
      if (value === photo) preview.replaceChildren(t('Preview unavailable', 'Aperçu non disponible'))
    }
    if (!file) return image.onerror()
    previewUrl = URL.createObjectURL(file)
    image.src = previewUrl
    preview.append(image)
  }

  find('#choose-photo').onclick = () => picker.click()
  picker.onchange = () => {
    if (picker.files.length) {
      photoTouched = true
      setPhoto(picker.files[0])
    }
    picker.value = ''
  }
  find('#remove-photo').onclick = () => {
    photoTouched = true
    generate.checked = false
    setPhoto(null)
  }

  function numberSteps() {
    Array.from(steps.children).forEach((row, i) => {
      const label = row.querySelector('label')
      label.textContent = t('Step ', 'Étape ') + (i + 1)
      label.htmlFor = row.querySelector('textarea').id = 'instruction-' + i
      const remove = row.querySelector('.remove-step')
      remove.setAttribute('aria-label', t('Remove step ', 'Retirer l’étape ') + (i + 1))
      remove.hidden = steps.children.length === 1
    })
  }

  function addStep(step = {}, index) {
    const row = document.querySelector('#step-template').content.firstElementChild.cloneNode(true)
    const input = row.querySelector('textarea')
    input.value = step.text ?? ''
    // Keep translations attached to the right step even if earlier rows are removed.
    originals.set(input, { original: { ...step, text: input.value.trim() }, index })
    row.querySelector('.remove-step').onclick = () => {
      row.remove()
      numberSteps()
    }
    steps.append(row)
    return input
  }

  find('#add-step').onclick = () => {
    const input = addStep()
    numberSteps()
    input.focus()
  }
  find('#delete-recipe').onclick = () => requestDeletion(editing)

  dialog.oncancel = event => { if (busy) event.preventDefault() }
  dialog.onclose = () => {
    if (referenceUrl) URL.revokeObjectURL(referenceUrl)
    referenceUrl = null
    find('#review-note').replaceChildren()
    photo = null
    clearPreview()
    steps.replaceChildren()
  }

  form.onsubmit = async event => {
    event.preventDefault()
    if (busy) return
    const link = recipeSource(source.value)
    if (link === null) {
      error.textContent = sourceMessage()
      source.focus()
      return
    }
    const { ingredients, positions } = lines.read(fields.ingredients.value)
    const rows = Array.from(steps.querySelectorAll('textarea'), input => ({
      value: input.value, ...originals.get(input)
    }))
    const recipe = {
      id: editing?.id ?? newId(),
      name: fields.namedItem('title').value.trim(),
      source: link,
      ingredients, swaps: retainSwaps(editing, ingredients), photo,
      steps: editedSteps(rows, positions)
    }
    // A background job may have finished while the editor was open.
    if (!photoTouched && !photo && editing?.photo && unchangedText(editing, recipe)) recipe.photo = editing.photo
    if (editing?.generatedPhoto && editing.photo === recipe.photo) recipe.generatedPhoto = true
    if (!recipe.photo && !generate.checked) recipe.skipCover = true
    if (editing?.translations && unchangedText(editing, recipe)) recipe.translations = editing.translations
    const facts = {
      yield: fields.recipeYield.value.trim(),
      prepMinutes: fields.prepMinutes.valueAsNumber || null,
      cookMinutes: fields.cookMinutes.valueAsNumber || null
    }
    if (facts.yield || facts.prepMinutes || facts.cookMinutes) recipe.facts = facts

    let added
    busy = true
    error.textContent = ''
    form.inert = true
    submit.textContent = t('Saving…', 'Enregistrement…')
    try {
      if (recipe.photo instanceof File) {
        added = await saveMedia(recipe.photo, 'image')
        recipe.photo = added
      }
      onSave(editing, recipe, !recipe.photo && canGenerate && generate.checked)
      if (editing?.photo !== recipe.photo) cleanup(editing?.photo)
      dialog.close()
    } catch (problem) {
      await cleanup(added)
      error.textContent = problem.message
    } finally {
      submit.textContent = t('Save recipe', 'Enregistrer')
      form.inert = busy = false
    }
  }

  return function openEditor(recipe = null, draft = null) {
    editing = draft ? null : recipe
    const initial = draft ?? recipe
    error.textContent = ''
    submit.textContent = t('Save recipe', 'Enregistrer')
    find('#editor-title').textContent = editing ? t('Edit recipe', 'Modifier la recette')
      : draft ? t('Review recipe', 'Vérifier la recette') : t('Add recipe', 'Ajouter une recette')
    const note = find('#review-note')
    find('#translation-edit-note').hidden = !editing
    find('#translation-save-note').hidden = true
    note.hidden = !draft
    note.textContent = draft?.note || t('Check the quantities and steps before saving.',
      'Vérifiez les quantités et les étapes avant d’enregistrer la recette.')
    const url = recipeSource(draft?.source)
    if (url) {
      const link = document.createElement('a')
      link.href = url
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      link.textContent = t('Source · ', 'Source · ') + new URL(url).hostname
      note.prepend(link)
    }
    if (draft?.reference) {
      const image = new Image()
      referenceUrl = URL.createObjectURL(draft.reference)
      image.src = referenceUrl
      image.alt = t('Recipe reference', 'Photo de référence de la recette')
      image.onerror = () => image.replaceWith(t('Unable to preview this file. Try a JPEG or PNG.',
        'Impossible d’afficher l’aperçu. Essayez une image JPEG ou PNG.'))
      note.append(image)
    }
    find('#delete-recipe').hidden = !editing
    fields.namedItem('title').value = initial?.name ?? ''
    fields.recipeYield.value = initial?.facts?.yield ?? ''
    fields.prepMinutes.value = initial?.facts?.prepMinutes || ''
    fields.cookMinutes.value = initial?.facts?.cookMinutes || ''
    lines = editableLines(initial?.ingredients?.map(line => draft ? ingredientInput(line) : line) ?? [], language())
    fields.ingredients.value = lines.text
    source.value = initial?.source ?? ''
    photoTouched = false
    canGenerate = false
    generate.checked = !editing?.skipCover
    setPhoto(editing?.photo ?? draft?.cover)
    const currentLines = lines
    service().then(enabled => {
      if (lines !== currentLines || !dialog.open) return
      canGenerate = enabled
      find('#translation-save-note').hidden = !enabled || !!editing
      coverOption.hidden = !enabled || !!photo
    })
    steps.replaceChildren()
    if (initial?.steps?.length) initial.steps.forEach(addStep)
    else addStep()
    numberSteps()
    dialog.showModal()
    find('.form-body').scrollTop = 0
  }
}
