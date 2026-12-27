// Handles local API requests for recipe imports, translations and generated covers.
import { createDraft, validDraftMode, validPreferences } from './provider.js'
import { fetchRecipeImage, fetchRecipePage } from './fetch-page.js'
import { recipeImageURLs, recipePageText } from './recipe-page.js'
import { translationInputError } from '../../shared/translation-validation.js'
import { generateCover, prepareCover } from './recipe-cover.js'
import { createDevStats } from './dev-stats.js'

const pageErrors = {
  INVALID_URL: [400, 'Enter a public recipe link.'],
  PAGE_TOO_LARGE: [413, 'The recipe page is too large.'],
  PAGE_UNAVAILABLE: [422, 'Could not read the recipe page.'],
  NO_RECIPE: [422, 'No complete recipe found on this page.']
}

// Covers are optional. A dead photo host must not lose a successful import.
async function attachCover(draft, page, fetchImage, parent) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(6000)])
  try {
    for (const url of recipeImageURLs(page.html, page.url).slice(0, 3)) {
      if (signal.aborted) return
      try {
        draft.cover = await fetchImage(url, { signal })
        return
      } catch { /* Try the next image advertised by the same page. */ }
    }
  } catch { /* The original recipe can still be reviewed and saved. */ }
}

// Development only. A deployed site needs an authenticated server route.
export function recipeRoute(apiKey, {
  fetchPage = fetchRecipePage, fetchImage = fetchRecipeImage, request = fetch, stats = createDevStats()
} = {}) {
  const running = new Set()
  function atLimit() {
    const { used, limit } = stats.quota()
    return used >= limit
  }
  return async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    function reply(status, data) {
      if (res.destroyed) return
      res.statusCode = status
      res.end(JSON.stringify(data))
    }
    const host = req.headers.host
    if (!/^127\.0\.0\.1:\d+$/.test(host) || req.socket.remoteAddress !== '127.0.0.1') {
      return reply(403, { error: 'Local requests only.' })
    }
    if (req.method === 'GET') return reply(200, { enabled: !!apiKey })
    if (!apiKey || req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json') {
      return reply(403, { error: 'Recipe assistance is not enabled for this request.' })
    }
    let slot, attempt
    let link = false
    let translating = false
    const controller = new AbortController()
    const { signal } = controller
    res.once('close', () => { if (!res.writableEnded) controller.abort() })
    try {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 3500000) return reply(413, { error: 'Try a smaller recipe photo.' })
        chunks.push(chunk)
      }
      let payload
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString())
      } catch {
        return reply(400, { error: 'Invalid request.' })
      }
      if (payload?.mode !== 'cover' && !validDraftMode(payload?.mode)) {
        return reply(400, { error: 'Invalid recipe mode.' })
      }
      // Acquire only after the asynchronous body read. A rejected request
      // must never clear another request's slot in the finally block.
      const target = ['cover', 'translate'].includes(payload.mode) ? payload.mode : 'recipe'
      if (running.has(target)) return reply(429, { error: 'A request of this type is already running.', code: 'BUSY' })
      if (atLimit()) return reply(429, { error: 'Daily recipe limit reached.' })
      slot = target
      running.add(slot)
      let cover
      if (slot === 'cover') {
        cover = prepareCover(payload)
        if (cover.code === 'COVER_TOO_LARGE') return reply(413, { code: cover.code, error: 'Recipe too long for a cover.' })
        if (cover.code) return reply(400, { code: cover.code, error: 'Invalid recipe for a cover.' })
      }
      translating = payload.mode === 'translate'
      if (translating) {
        const code = translationInputError(payload)
        if (code === 'TRANSLATION_TOO_LARGE') return reply(413, { code, error: 'Recipe too long to translate.' })
        if (code) return reply(400, { code, error: 'Invalid recipe or translation language.' })
      }
      if (!validPreferences(payload)) {
        return reply(400, { error: 'Invalid recipe preferences.' })
      }
      link = payload.mode === 'link'
      let page
      if (link) {
        const { url, region, language } = payload
        if (typeof url !== 'string' || url.length > 4096 || !region) {
          return reply(400, { code: 'INVALID_URL', error: 'Invalid recipe link or region.' })
        }
        // Never accept client-supplied page content, model options or source attribution.
        page = await fetchPage(url.trim(), { signal })
        const text = recipePageText(page.html)
        if (!text) return reply(422, { code: 'NO_RECIPE', error: 'No recipe found on this page.' })
        payload = { mode: 'link', text, region, language }
        // A cover may have used the last shared request while the page loaded.
        if (atLimit()) return reply(429, { error: 'Daily recipe limit reached.' })
      }
      signal.throwIfAborted()
      // Start metering at dispatch, after the provider adapter validates its input.
      const send = (...args) => {
        stats.quota().used++
        attempt = { mode: payload.mode, start: Date.now() }
        return request(...args)
      }
      const report = usage => { attempt.usage = usage }
      if (cover) return reply(200, await generateCover(cover.prompt, apiKey, send, signal, report))
      const draft = await createDraft(payload, apiKey, send, signal, report)
      if (link) {
        draft.source = page.url
        await attachCover(draft, page, fetchImage, signal)
      }
      reply(200, draft)
    } catch (problem) {
      if (signal.aborted) return
      if (slot === 'cover') return reply(502, { code: 'AI_UNAVAILABLE', error: 'Could not generate a recipe cover.' })
      if (translating) {
        if (problem.code === 'TRANSLATION_MISMATCH') {
          return reply(502, { code: problem.code, error: 'The translation changed measurements or recipe structure.' })
        }
        return reply(502, { code: 'AI_UNAVAILABLE', error: 'Could not translate this recipe.' })
      }
      if (link && Object.hasOwn(pageErrors, problem.code)) {
        const [status, error] = pageErrors[problem.code]
        return reply(status, { code: problem.code, error })
      }
      if (link) return reply(502, { code: 'AI_UNAVAILABLE', error: 'Could not extract this recipe with OpenAI.' })
      reply(502, { error: 'Could not get a complete recipe. Check your API configuration or try a clearer input.' })
    } finally {
      if (slot) running.delete(slot)
      try {
        if (attempt) stats.inference(attempt, !signal.aborted && res.statusCode === 200)
        else if (res.statusCode === 429) stats.blocked()
      } catch { /* Statistics never change a recipe response. */ }
    }
  }
}
