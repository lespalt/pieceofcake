// Queues cover photos and discards results if the recipe changed during generation.
import { account } from './session.js'
import { importCover as decode, saveMedia as store, deleteMedia as discard } from './media.js'

// The request body doubles as an immutable snapshot. Translation results,
// substitutions and unrelated metadata can arrive while a cover is pending.
function coverBody({ name, ingredients = [], steps = [] }) {
  if (!Array.isArray(ingredients) || !Array.isArray(steps)) return
  const instructions = steps.map(step => typeof step === 'string' ? step : step?.text)
  if (![name, ...ingredients, ...instructions].every(value => typeof value === 'string' && value.trim())) return
  return JSON.stringify({ mode: 'cover', name, ingredients, steps: instructions })
}

export function createCoverJobs({
  lookup, save, onChange,
  request = account.request, importCover = decode, saveMedia = store, deleteMedia = discard,
}) {
  const states = new Map()
  const pending = new Map()
  let tail = Promise.resolve()
  const status = id => states.get(id) ?? ''

  function update(id, state) {
    if (status(id) === state) return
    if (state) states.set(id, state)
    else states.delete(id)
    try { onChange?.(id, state) } catch { /* A view error must not stop later jobs. */ }
  }

  function cancel(id) {
    const controller = pending.get(id)
    pending.delete(id)
    controller?.abort()
    update(id, '')
  }

  async function run(id, body, controller) {
    function current() {
      if (pending.get(id) !== controller) return
      const recipe = lookup(id)
      if (recipe && !recipe.photo && coverBody(recipe) === body) return recipe
    }

    let photo
    let state = ''
    try {
      if (!current()) return
      const response = await request('./api/recipe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body, signal: controller.signal,
      })
      if (!current()) return
      if (!response.ok) {
        state = response.status === 429 ? 'limit'
          : [403, 503].includes(response.status) ? 'unavailable' : 'failed'
        return
      }
      const result = await response.json()
      if (!current()) return
      const file = await importCover(result.cover)
      if (!current()) return
      if (!file) throw new Error('Invalid cover')
      photo = await saveMedia(file, 'image')
      const latest = current()
      if (!latest) return
      if (!photo || save(latest, photo) !== true) state = 'failed'
      else photo = undefined // The saved recipe now owns this file.
    } catch {
      state = 'failed'
    } finally {
      if (photo) {
        try { await deleteMedia(photo) } catch { /* Best effort if storage is unavailable. */ }
      }
      // An older cancelled job must never clear a newer job for the same ID.
      if (pending.get(id) === controller) {
        try { if (state && !current()) state = '' } catch { state = 'failed' }
        pending.delete(id)
        update(id, state)
      }
    }
  }

  function enqueue(recipe) {
    if (!recipe?.id || recipe.photo || pending.has(recipe.id)) return
    const { id } = recipe
    const body = coverBody(recipe)
    if (!body) return update(id, 'failed')
    const controller = new AbortController()
    pending.set(id, controller)
    tail = tail.then(() => run(id, body, controller))
    update(id, 'pending')
    return tail
  }

  return { enqueue, cancel, status }
}
