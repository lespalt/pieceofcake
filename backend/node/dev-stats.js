// Tracks visits, AI requests and the daily quota in memory for each local Vite server.
const pages = new Set(['recipes', 'recipe', 'groceries', 'ingredients', 'favorites', 'pantry'])
const events = new Set(['open', 'reload', 'view'])
const dayOf = time => new Date(time).toISOString().slice(0, 10)
const tokenCount = n => Number.isSafeInteger(n) && n >= 0

export function createDevStats({ canRead = () => false } = {}) {
  const days = {}
  let since = null
  let quotaDay, daily

  function quota() {
    const today = dayOf(Date.now())
    if (quotaDay !== today) {
      quotaDay = today
      daily = { used: 0, limit: 25 }
    }
    return daily
  }

  function prune() {
    const oldest = dayOf(Date.now() - 89 * 86_400_000)
    for (const date of Object.keys(days)) if (date < oldest) delete days[date]
  }

  function counters(time = Date.now()) {
    const date = dayOf(time)
    const iso = new Date(time).toISOString()
    if (!since || iso < since) since = iso
    if (!days[date]) prune()
    return days[date] ??= { loads: 0, reloads: 0, visits: 0, views: {}, ai: {}, blocked: 0 }
  }

  function inference({ mode, start, usage }, success) {
    const { ai } = counters(start)
    const counts = ai[mode] ??= { ok: 0, failed: 0, ms: 0, input: 0, output: 0, reported: 0 }
    counts[success ? 'ok' : 'failed']++
    counts.ms += Math.max(0, Date.now() - start)
    if (tokenCount(usage?.input_tokens) && tokenCount(usage?.output_tokens)) {
      counts.input += usage.input_tokens
      counts.output += usage.output_tokens
      counts.reported++
    }
  }

  async function route(req, res) {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    function reply(status, data = { error: 'Invalid statistics request.' }) {
      res.statusCode = status
      res.end(JSON.stringify(data))
    }
    const { host, origin } = req.headers
    if (!/^127\.0\.0\.1:\d+$/.test(host) || req.socket.remoteAddress !== '127.0.0.1' ||
        (origin !== undefined && origin !== 'http://' + host)) return reply(403)
    if (req.method === 'GET') {
      // The standalone development server has no signed-in accounts.
      if (!canRead(req)) return reply(403)
      prune()
      return reply(200, { since, today: dayOf(Date.now()), quota: quota(), days })
    }
    if (req.method !== 'POST') return reply(405)
    if (!origin) return reply(403)
    if (req.headers['content-type'] !== 'application/json') return reply(415)
    let data
    try {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 512) return reply(413)
        chunks.push(chunk)
      }
      data = JSON.parse(Buffer.concat(chunks).toString())
    } catch { return reply(400) }
    if (!pages.has(data?.page) || !events.has(data.event) || typeof data.visit !== 'boolean' ||
        Object.keys(data).length !== 3) return reply(400)
    const day = counters()
    if (data.event !== 'view') day.loads++
    if (data.event === 'reload') day.reloads++
    if (data.visit) day.visits++
    day.views[data.page] = (day.views[data.page] ?? 0) + 1
    reply(200, { ok: true })
  }

  return { quota, route, inference, blocked() { counters().blocked++ } }
}
