// Tracks visits and page views, then summarizes traffic and AI usage for the admin dashboard.
import { account } from './session.js'
// The only information about a view sent to the server is a page category,
// the kind of navigation, and whether it starts a visit.
export const pages = ['recipes', 'recipe', 'groceries', 'ingredients', 'favorites', 'pantry']
// Keep previously recorded searches in historical request totals.
export const modes = ['link', 'photo', 'text', 'translate', 'cover', 'search']
const endpoint = './api/stats'
const visitTimeout = 30 * 60 * 1000

export function activity({ request = fetch, now = Date.now, storage, reloaded = false } = {}) {
  const key = account.key('piece-of-cake:last-view:v1')
  let first = true, last = 0
  const pending = new Set()
  async function track(page) {
    if (!pages.includes(page)) return
    const time = now()
    try {
      const store = storage ?? localStorage
      last = Number(store.getItem(key)) || last
      store.setItem(key, String(time))
    } catch { /* Without browser storage only this tab can remember the last view. */ }
    const visit = !last || time < last || time - last >= visitTimeout
    last = time
    const event = first ? (reloaded ? 'reload' : 'open') : 'view'
    first = false
    const write = request(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page, event, visit }), keepalive: true, signal: AbortSignal.timeout(4000)
    })
    pending.add(write)
    try { await write } catch { /* A missing stats endpoint never blocks navigation. */ }
    finally { pending.delete(write) }
  }
  async function read(signal) {
    await Promise.allSettled(pending)
    const response = await request(endpoint, { cache: 'no-store', signal })
    if (!response.ok) throw Error('Statistics unavailable')
    return response.json()
  }
  return { track, read }
}

const dayMs = 86400000
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0
const blankAI = () => ({ ok: 0, failed: 0, ms: 0, input: 0, output: 0, reported: 0 })

// Use the server's UTC date and only the portion of a period actually covered.
export function summarizeStats(snapshot, period) {
  const { today, days, since } = snapshot
  const end = Date.parse(today + 'T00:00:00Z')
  if (!Number.isFinite(end) || !days || ![1, 7, 30, 90].includes(period)) throw Error('Invalid statistics')
  const start = Math.max(end - (period - 1) * dayMs, since ? Math.floor(Date.parse(since) / dayMs) * dayMs : end)
  const result = {
    visits: 0, loads: 0, reloads: 0, views: 0, blocked: 0, daily: [],
    pages: Object.fromEntries(pages.map(page => [page, 0])),
    tasks: Object.fromEntries(modes.map(mode => [mode, blankAI()])), ai: blankAI()
  }
  for (let time = end; time >= start; time -= dayMs) {
    const date = new Date(time).toISOString().slice(0, 10)
    const day = days[date] ?? {}
    const row = { date, visits: count(day.visits), views: 0, requests: 0 }
    for (const key of ['visits', 'loads', 'reloads', 'blocked']) result[key] += count(day[key])
    for (const page of pages) {
      const views = count(day.views?.[page])
      result.pages[page] += views
      row.views += views
    }
    result.views += row.views
    for (const mode of modes) {
      const data = day.ai?.[mode]
      if (!data) continue
      for (const key of Object.keys(result.ai)) {
        result.tasks[mode][key] += count(data[key])
        result.ai[key] += count(data[key])
      }
      row.requests += count(data.ok) + count(data.failed)
    }
    result.daily.push(row)
  }
  return result
}
