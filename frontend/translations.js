// Looks up saved recipe translations and queues or resumes requests for missing languages.
import { account } from './session.js'
import { t } from './i18n.js'
import { checkedTranslation, translationInputError } from '../shared/translation-validation.js'

export function recipeText(recipe) {
  return {
    name: recipe.name,
    ingredients: recipe.ingredients,
    steps: recipe.steps.map(step => step.text)
  }
}

export function unchangedText(before, after) {
  return !!before && !!after && JSON.stringify(recipeText(before)) === JSON.stringify(recipeText(after))
}

export function savedTranslation(recipe, language) {
  const copy = recipe.translations?.[language]
  const valid = text => typeof text === 'string' && text.trim()
  if (!valid(copy?.name)) return
  for (const field of ['ingredients', 'steps']) {
    const rows = copy[field]
    if (!Array.isArray(rows) || rows.length !== recipe[field].length || !rows.every(valid)) return
  }
  return copy
}

function failure(status, code) {
  if (status === 403) return t('OpenAI translation needs a server API key.', 'La traduction avec OpenAI nécessite une clé d’API sur le serveur.', 'Für OpenAI-Übersetzungen ist ein API-Schlüssel auf dem Server erforderlich.')
  if (status === 413) return t('This recipe is too long to translate.', 'Cette recette est trop longue à traduire.', 'Dieses Rezept ist zu lang zum Übersetzen.')
  if (status === 429) return t('Another request is running or the daily limit was reached.', 'Une demande est en cours ou la limite quotidienne est atteinte.', 'Eine Anfrage läuft bereits oder das Tageslimit ist erreicht.')
  if (code === 'TRANSLATION_MISMATCH') return t('The quantities or steps did not match. The original is unchanged.', 'Les quantités ou les étapes diffèrent. La recette originale est intacte.', 'Mengen oder Schritte stimmen nicht überein. Das Original bleibt unverändert.')
  return t('Could not translate this recipe. Check the connection and API credits.', 'Traduction impossible. Vérifiez la connexion et les crédits d’API.', 'Übersetzung fehlgeschlagen. Prüfe die Verbindung und das API-Guthaben.')
}

// Send only the original recipe text. Never translate a translation or send
// source URLs, media, shopping activity or saved translations with the request.
export async function translateRecipe(recipe, language, signal, request = account.request) {
  if (savedTranslation(recipe, language)) return recipe
  let response, copy
  try {
    response = await request('./api/recipe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'translate', language, ...recipeText(recipe) }), signal
    })
    copy = await response.json()
  } catch {
    throw new Error(failure())
  }
  if (!response.ok) {
    throw Object.assign(new Error(failure(response.status, copy?.code)), {
      status: response.status, code: copy?.code
    })
  }
  try {
    copy = checkedTranslation(recipeText(recipe), copy)
  } catch {
    throw Object.assign(new Error(failure(502, 'TRANSLATION_MISMATCH')), { code: 'TRANSLATION_MISMATCH' })
  }
  return { ...recipe, translations: { ...recipe.translations, [language]: copy } }
}

const targets = ['en', 'fr', 'de']

// Keep a tab-local list of unstarted targets. A reload must never send an
// in-flight request a second time or pay to translate a different revision.
async function fingerprint(source) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

function pause(ms, signal) {
  return new Promise(resolve => {
    const timer = setTimeout(finish, ms)
    function finish() {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    signal.addEventListener('abort', finish, { once: true })
  })
}

// The server accepts one translation at a time. Queue across recipes and
// persist each checked language immediately, preserving edits to other fields.
export function createTranslationJobs({ lookup, save, onChange, request = account.request, wait = pause, storage }) {
  const storageKey = account.key('piece-of-cake:translations:v1')
  const pending = new Map()
  const states = new Map()
  const status = id => states.get(id) ?? ''
  let tail = Promise.resolve()
  try { storage ??= globalThis.window?.sessionStorage } catch { /* Optional, including in private browsing. */ }

  function checkpoint() {
    if (!storage) return
    const records = []
    for (const [id, { hash, remaining }] of pending) {
      if (hash && remaining.length) records.push({ id, hash, remaining })
    }
    try {
      if (records.length) storage.setItem(storageKey, JSON.stringify(records))
      else storage.removeItem(storageKey)
    } catch {
      // Avoid retaining a stale marker if, for example, the tab runs out of storage.
      try { storage.removeItem(storageKey) } catch { /* May be disabled. */ }
    }
  }

  function update(id, state, language) {
    if (!language && status(id) === state) return
    if (state) states.set(id, state)
    else states.delete(id)
    try { onChange?.(id, state, language) } catch { /* Rendering must not interrupt storage. */ }
  }

  function cancel(id) {
    pending.get(id)?.controller.abort()
    pending.delete(id)
    checkpoint()
    update(id, '')
  }

  async function run(id, job) {
    const { signal } = job.controller
    function current() {
      if (signal.aborted || pending.get(id) !== job) return
      const recipe = lookup(id)
      if (recipe && JSON.stringify(recipeText(recipe)) === job.source) return recipe
    }

    let state = ''
    try {
      if (!await job.ready) return
      let delay = 1000
      while (job.remaining.length) {
        const before = current()
        if (!before) return
        const language = job.remaining.shift()
        checkpoint()
        if (savedTranslation(before, language)) continue
        let translated
        try {
          const timeout = AbortSignal.any([signal, AbortSignal.timeout(90000)])
          translated = await translateRecipe(before, language, timeout, request)
        } catch (error) {
          if (!current()) return
          // A busy lock rejected this request before provider dispatch.
          // Never blindly retry a paid or ambiguous call.
          if (error.status === 429 && error.code === 'BUSY' && delay <= 32000) {
            job.remaining.unshift(language)
            checkpoint()
            await wait(delay, signal)
            delay *= 2
            continue
          }
          if (error.code === 'TRANSLATION_MISMATCH') continue
          state = error.status === 429 ? 'limit' :
            [401, 403, 503].includes(error.status) ? 'unavailable' : 'failed'
          return
        }
        delay = 1000
        const latest = current()
        if (!latest) return
        if (savedTranslation(latest, language)) continue
        if (save(latest, language, translated.translations[language]) !== true) {
          state = 'failed'
          return
        }
        update(id, 'pending', language)
      }
      const saved = current()
      if (saved && targets.some(language => !savedTranslation(saved, language))) state = 'failed'
    } catch {
      state = 'failed'
    } finally {
      if (pending.get(id) === job) {
        pending.delete(id)
        checkpoint()
        update(id, state)
      }
    }
  }

  function schedule(recipe, languages, previousHash) {
    if (!recipe?.id) return
    const { id } = recipe
    const text = recipeText(recipe)
    const source = JSON.stringify(text)
    const old = pending.get(id)
    if (old?.source === source) return old.task
    if (old) cancel(id)
    const remaining = languages.filter(language => !savedTranslation(recipe, language))
    if (!remaining.length) return update(id, '')
    if (translationInputError({ ...text, language: 'en' })) return update(id, 'failed')
    const job = { source, remaining, hash: previousHash, controller: new AbortController() }
    pending.set(id, job)
    job.ready = !storage || fingerprint(source).then(hash => {
      if (pending.get(id) !== job || (previousHash && previousHash !== hash)) return false
      job.hash = hash
      checkpoint()
      return true
    }, () => !previousHash)
    job.task = tail = tail.then(() => run(id, job))
    update(id, 'pending')
    return job.task
  }

  function enqueue(recipe, preferredLanguage) {
    const order = targets.includes(preferredLanguage) ? [preferredLanguage, ...targets] : targets
    return schedule(recipe, [...new Set(order)])
  }

  async function resume() {
    if (!storage) return
    let records
    try { records = JSON.parse(storage.getItem(storageKey)) } catch { /* Ignore damaged session data. */ }
    if (!Array.isArray(records)) return
    for (const record of records) {
      if (!record?.id || !record.hash || !Array.isArray(record.remaining) || pending.has(record.id)) continue
      const languages = [...new Set(record.remaining.filter(language => targets.includes(language)))]
      schedule(lookup(record.id), languages, record.hash)
    }
    checkpoint()
    await tail
  }

  function clear() {
    for (const id of pending.keys()) cancel(id)
    checkpoint()
    states.clear()
  }

  return { enqueue, cancel, status, resume, clear }
}
