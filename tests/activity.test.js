// Tests visit counting across tabs and dashboard summaries by date and AI usage.
import test from 'node:test'
import assert from 'node:assert/strict'
import { activity, summarizeStats } from '../frontend/activity.js'

test('visits span tabs and reloads until 30 minutes between views, without identifying a recipe', async () => {
  let time = Date.UTC(2026, 9, 1)
  let value
  const events = []
  const options = {
    now: () => time,
    storage: { getItem: () => value, setItem: (_, v) => { value = v } },
    request: async (url, init) => events.push([url, JSON.parse(init.body)])
  }
  const first = activity(options)
  await first.track('recipes')
  await first.track('recipe/private-id')
  time += 25 * 60000
  await activity({ ...options, reloaded: true }).track('groceries')
  time += 10 * 60000
  await first.track('recipe')
  time += 30 * 60000
  await first.track('pantry')
  assert.deepEqual(events, [
    ['./api/stats', { page: 'recipes', event: 'open', visit: true }],
    ['./api/stats', { page: 'groceries', event: 'reload', visit: false }],
    ['./api/stats', { page: 'recipe', event: 'view', visit: false }],
    ['./api/stats', { page: 'pantry', event: 'view', visit: true }]
  ])
})

test('opening the dashboard waits for pending views and handles an unavailable server', async () => {
  const write = Promise.withResolvers()
  let reads = 0
  const tracker = activity({
    storage: { getItem() { throw Error('unavailable') } },
    request: async (_, options) => {
      if (options.method === 'POST') return write.promise
      reads++
      return Response.json({ days: {} })
    }
  })
  const pending = tracker.track('favorites')
  const result = tracker.read()
  await Promise.resolve()
  assert.equal(reads, 0)
  write.reject(Error('offline'))
  await pending
  assert.deepEqual(await result, { days: {} })
  await assert.rejects(activity({ request: async () => new Response(null, { status: 401 }) }).read())
})

test('periods use the server UTC date, omit pre-collection dates and separate unreported usage and blocked requests', () => {
  const snapshot = {
    since: '2026-12-24T23:59:59Z', today: '2027-01-01', days: {
      '2026-12-24': { visits: 8, views: { recipe: 10 } },
      '2026-12-26': { visits: 1, loads: 2, views: { recipe: 2, groceries: 1 }, ai: {
        text: { ok: 1, failed: 1, ms: 3100, reported: 1, input: 20, output: 100 }
      } },
      '2027-01-01': { visits: 2, loads: 3, reloads: 1, views: { recipes: 1, pantry: 2 }, blocked: 2,
        ai: { cover: { ok: 2, ms: 65000 }, text: { ok: 1, ms: 1000, reported: 1, input: 45, output: 55 } } }
    }
  }
  const today = summarizeStats(snapshot, 1)
  assert.deepEqual(today.daily, [{ date: '2027-01-01', visits: 2, views: 3, requests: 3 }])
  const week = summarizeStats(snapshot, 7)
  assert.equal(week.daily.length, 7)
  assert.equal(week.daily[1].views, 0)
  assert.equal(week.visits, 3)
  assert.equal(week.loads, 5)
  assert.equal(week.reloads, 1)
  assert.equal(week.blocked, 2)
  assert.equal(week.pages.pantry, 2)
  assert.equal(week.views, 6)
  assert.deepEqual(week.ai, { ok: 4, failed: 1, ms: 69100, input: 65, output: 155, reported: 2 })
  assert.equal(week.tasks.text.ms, 4100)
  assert.equal(week.tasks.cover.reported, 0)
  assert.equal(summarizeStats(snapshot, 30).visits, 11)
  assert.equal(summarizeStats(snapshot, 90).daily.length, 9)
})
