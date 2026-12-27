// Turns pasted text, recipe links and photos into editable drafts for review.
import { account } from './session.js'
import { parseRecipeText } from './text-import.js'
import { importCover, preparePhoto } from './media.js'
import { recipeSource } from './recipe-editor.js'
import { language, region, t } from './i18n.js'

async function scanData(file) {
  const blob = await preparePhoto(file)
  if (blob.size > 2_500_000) throw new Error(t('Try a smaller photo of just the recipe.',
    'Essayez une photo plus petite qui montre seulement la recette.'))
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(t('Could not read the recipe photo.', 'Impossible de lire la photo de la recette.')))
    reader.onload = () => resolve(reader.result)
    reader.readAsDataURL(blob)
  })
}

function importError(status, message, code) {
  switch (code) {
    case 'INVALID_URL':
      return t('Enter a public recipe link starting with https:// or http://.',
        'Entrez un lien public vers une recette qui commence par https:// ou http://.')
    case 'PAGE_TOO_LARGE':
      return t('This page is too large. Paste the recipe text instead.',
        'Cette page est trop volumineuse. Collez la recette dans la zone de texte.')
    case 'PAGE_UNAVAILABLE':
      return t('We couldn’t read this page. Check the link or paste the recipe text instead.',
        'Impossible de lire la page. Vérifiez le lien ou collez la recette dans la zone de texte.')
    case 'NO_RECIPE':
      return t('No complete recipe found. Link to a single recipe or paste the ingredients and steps.',
        'Aucune recette complète trouvée. Utilisez le lien d’une seule recette ou collez les ingrédients et les étapes dans la zone de texte.')
    case 'AI_UNAVAILABLE':
      return t('OpenAI couldn’t process this recipe. Check the API key and credits or try again later.',
        'OpenAI n’a pas pu traiter la recette. Vérifiez la clé d’API et les crédits ou réessayez plus tard.')
  }
  const french = {
    403: 'L’aide à l’importation n’est pas activée pour cette demande.',
    413: 'Essayez une photo plus petite.',
    429: message === 'A request of this type is already running.' ? 'Une demande de ce type est déjà en cours.' : 'La limite quotidienne de demandes est atteinte.',
    502: 'Impossible d’obtenir la recette complète. Vérifiez la configuration de l’API ou essayez un texte ou une photo plus lisible.'
  }
  return t(message || 'Could not import this recipe.', french[status] || 'Impossible d’importer cette recette.')
}

const endpoint = './api/recipe'
let checking
export function recipeService() {
  // Share the capability check while going from the input dialog to review.
  checking ??= account.request(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(4000) })
    .then(async response => response.ok && (await response.json()).enabled === true)
    .catch(() => false)
    .finally(() => { checking = null })
  return checking
}

// Match only a standalone URL. Links in a copied answer remain part of the text.
export function pastedLink(value) {
  const text = value.trim()
  const candidate = text.match(/^<([^\s<>]+)>$/)?.[1] ??
    text.match(/^\[[^\]\n]*\]\((https?:\/\/\S+)\)$/i)?.[1] ?? text
  if (/\s/.test(candidate)) return ''
  return recipeSource(candidate) || ''
}

export function setupImporter(review) {
  const dialog = document.querySelector('#importer')
  const form = dialog.querySelector('form')
  const find = selector => dialog.querySelector(selector)
  const { mode, notes, scan, ai } = form.elements
  const error = find('[role=alert]')
  const submit = find('[type=submit]')
  const hint = find('#import-hint')
  const image = find('#import-photo img')
  let enabled = false
  let pending, file, preview

  function update() {
    const photo = mode.value === 'photo'
    const link = !photo && pastedLink(notes.value)
    error.textContent = ''
    find('#import-text').hidden = notes.disabled = photo
    find('#import-photo').hidden = scan.disabled = !photo
    notes.required = !photo
    find('#assist').hidden = !enabled || photo || !!link
    find('#import-text span').textContent = t('Recipe text or link', 'Texte ou lien de la recette', 'Rezepttext oder Link')
    notes.placeholder = t('Paste a recipe link, a ChatGPT reply or your own notes…',
      'Collez un lien, une réponse de ChatGPT ou vos notes…',
      'Rezeptlink, ChatGPT-Antwort oder eigene Notizen einfügen…')
    submit.disabled = (link && !enabled) || (photo && !file)
    submit.textContent = photo && !enabled ? t('Use as reference', 'Utiliser comme modèle') : t('Review recipe', 'Vérifier la recette')
    if (link) {
      hint.textContent = enabled
        ? t('OpenAI will read this recipe link using API credits.', 'OpenAI lira cette recette avec vos crédits d’API.', 'OpenAI liest den Rezeptlink und verwendet dafür API-Guthaben.')
        : t('Recipe links need an OpenAI API key. You can paste the recipe text instead.',
            'Un lien nécessite une clé d’API OpenAI. Vous pouvez aussi coller le texte de la recette.',
            'Für Links wird ein OpenAI-API-Schlüssel benötigt. Du kannst den Rezepttext direkt einfügen.')
    } else if (photo) {
      hint.textContent = enabled
        ? t('OpenAI reads the recipe from the photo using API credits.', 'OpenAI lit la recette sur la photo avec vos crédits d’API.', 'OpenAI liest das Rezept im Foto und verwendet dafür API-Guthaben.')
        : t('Keep the photo beside the form and type the recipe yourself.', 'Gardez la photo à côté du formulaire pour saisir la recette.', 'Nutze das Foto als Vorlage und gib das Rezept selbst ein.')
    } else {
      hint.textContent = enabled && ai.checked
        ? t('OpenAI will organize your text using API credits.', 'OpenAI organisera votre texte avec vos crédits d’API.', 'OpenAI strukturiert deinen Text mit API-Guthaben.')
        : t('Copy a whole ChatGPT answer, including headings and lists. You can edit it before saving.',
            'Copiez la réponse de ChatGPT avec ses titres et ses listes. Vous pourrez la modifier avant de l’enregistrer.',
            'Kopiere die ganze ChatGPT-Antwort mit Überschriften und Listen. Du kannst sie vor dem Speichern bearbeiten.')
    }
  }

  function chooseFile(value) {
    if (preview) URL.revokeObjectURL(preview)
    preview = null
    file = value
    image.hidden = !file
    find('#import-photo svg').toggleAttribute('hidden', !!file)
    find('#import-photo small').textContent = file?.name || t('Or paste a screenshot', 'Ou collez une capture d’écran', 'Oder Screenshot einfügen')
    if (file) {
      preview = URL.createObjectURL(file)
      image.src = preview
    } else image.removeAttribute('src')
  }
  scan.onchange = () => {
    chooseFile(scan.files[0])
    update()
  }
  form.onchange = event => {
    if (['mode', 'ai'].includes(event.target.name)) update()
  }
  notes.oninput = update

  function busy(value) {
    form.setAttribute('aria-busy', value)
    for (const control of form.querySelectorAll(':scope > .options, :scope > label, footer')) control.inert = value
  }

  async function open(text = '', photo = null) {
    enabled = false
    mode.value = photo ? 'photo' : 'text'
    ai.checked = false
    if (text && !photo) notes.value = text
    chooseFile(photo)
    update()
    dialog.showModal()
    if (!photo) notes.focus()
    enabled = await recipeService()
    if (dialog.open && !pending) update()
  }
  document.querySelector('#recipes .add').onclick = () => open()
  find('#write-recipe').onclick = () => {
    dialog.close()
    review()
  }

  // A user paste on the cookbook is equivalent to opening Add recipe first.
  // Never read the clipboard proactively or submit its contents automatically.
  document.addEventListener('paste', event => {
    if (pending || event.defaultPrevented) return
    const paste = event.clipboardData
    if (!paste) return
    const text = paste.getData('text/plain')
    const photo = !text.trim() && Array.from(paste.files).find(file => file.type.startsWith('image/'))
    if (dialog.open) {
      if (photo) {
        event.preventDefault()
        mode.value = 'photo'
        chooseFile(photo)
        update()
      }
      return
    }
    if (document.querySelector('#recipes').hidden || document.querySelector('dialog[open]') ||
        event.target.closest?.('input,textarea,[contenteditable=true]') || (!photo && !text.trim())) return
    event.preventDefault()
    open(text, photo)
  })

  dialog.onclose = () => {
    pending?.abort()
    pending = null
    busy(false)
    chooseFile(null)
    scan.value = ''
  }
  form.onsubmit = async event => {
    event.preventDefault()
    if (pending) return
    const text = notes.value.trim()
    const photo = mode.value === 'photo'
    const link = !photo && pastedLink(text)
    if (link && !enabled) return
    if (link && link.length > 4096) {
      error.textContent = importError(400, '', 'INVALID_URL')
      return
    }
    if (!photo && text.length > 16000) {
      error.textContent = t('Trim the text to 16,000 characters or fewer. Keep just one recipe.',
        'Limitez le texte à 16 000 caractères en gardant une seule recette.',
        'Kürze den Text auf höchstens 16.000 Zeichen und behalte nur ein Rezept.')
      return
    }
    if (!photo && !text) {
      error.textContent = t('Add some text first.', 'Entrez du texte avant de continuer.')
      notes.focus()
      return
    }
    if (photo && !file) return
    const controller = new AbortController()
    pending = controller
    try {
      let draft
      if (!photo && !link && !(enabled && ai.checked)) {
        draft = parseRecipeText(text)
      } else if (photo && !enabled) {
        draft = { reference: file, note: t('Type from the photo below. The reference stays on this screen only.',
          'Recopiez la recette à partir de la photo ci-dessous. Elle sera visible uniquement sur cet écran.') }
      } else {
        busy(true)
        submit.textContent = link ? t('Reading recipe…', 'Lecture en cours…') : t('Working…', 'Importation…')
        const body = {
          mode: link ? 'link' : photo ? 'photo' : 'text',
          region: region(), language: language()
        }
        if (link) body.url = link
        else if (photo) body.image = await scanData(file)
        else body.text = text
        const response = await account.request(endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body), signal: controller.signal
        })
        draft = await response.json()
        if (!response.ok) throw new Error(importError(response.status, draft.error, draft.code))
        if (controller.signal.aborted) return
        if (draft.cover !== undefined) {
          draft.cover = link ? await importCover(draft.cover) : undefined
        }
        if (photo) draft.reference = file
      }
      if (!controller.signal.aborted) {
        if (!photo) notes.value = ''
        dialog.close()
        review(draft)
      }
    } catch (problem) {
      if (!controller.signal.aborted) {
        update()
        error.textContent = problem instanceof TypeError || problem instanceof SyntaxError
          ? t('Could not reach the recipe service. Try again.', 'Le service de recettes ne répond pas. Réessayez.')
          : problem.message
      }
    } finally {
      if (controller === pending) {
        busy(false)
        pending = null
      }
    }
  }
}
