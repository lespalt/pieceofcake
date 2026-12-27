// Syncs the signed-in member's cookbook and lists across devices and merges concurrent edits.
import { newId } from './model.js'
import { collectionKey } from './collections.js'

import { account } from './session.js'
export { hosted } from './session.js'

function same(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]))
}
const fields = ['recipes', 'groceries', 'favorites', 'pantry']
const shared = data => Object.fromEntries(fields.map(field => [field, data[field]]))
const groceryKey = item => item.name.trim().toLowerCase().replace(/\s+/g, ' ')

// Merge only the changes made since the last acknowledged revision. Preserve
// both versions of a concurrently edited recipe when the edits cannot combine.
export function mergeKitchen(before, local, server) {
  const merged = {}
  let copies = false
  for (const field of fields) {
    const keyOf = field === 'recipes' ? r => r.id : field === 'groceries' ? groceryKey : collectionKey
    const index = rows => new Map(rows.map(row => [keyOf(row), row]))
    const original = index(before[field])
    const ours = index(local[field])
    const theirs = index(server[field])
    const result = []
    for (const id of new Set([...theirs.keys(), ...ours.keys()])) {
      const old = original.get(id), left = ours.get(id), right = theirs.get(id)
      if (same(old, left) || same(left, right)) {
        if (right !== undefined) result.push(right)
      } else if (same(old, right)) {
        if (left !== undefined) result.push(left)
      } else if (left === undefined || right === undefined || typeof left === 'string') {
        // A new edit takes precedence over a simultaneous deletion.
        result.push(left ?? right)
      } else {
        const row = { ...right }
        let conflict = false
        for (const prop of new Set([...Object.keys(old ?? {}), ...Object.keys(left), ...Object.keys(right)])) {
          if (same(old?.[prop], left[prop]) || same(left[prop], right[prop])) continue
          if (!same(old?.[prop], right[prop])) {
            if (field === 'recipes') conflict = true
            if (prop === 'sources') {
              row.sources = [...new Set([...right.sources, ...left.sources])]
              continue
            }
          }
          if (prop in left) row[prop] = left[prop]
          else delete row[prop]
        }
        // Never attach a translation, generated photo or swap to a different
        // text when two devices changed dependent fields on the same recipe.
        if (field === 'recipes' && ['name', 'ingredients', 'steps'].some(p => !same(left[p], right[p]))) conflict = true
        if (conflict) {
          copies = true
          result.push(right, { ...left, id: newId(), name: left.name + ' (2)' })
        } else result.push(row)
      }
    }
    merged[field] = result
  }
  return { kitchen: merged, copies }
}

export function accountSync({ apply, status, busy, request = account.request, storage = sessionStorage, key = account.key('piece-of-cake:pending:v1') }) {
  let base, wanted, running = false, retry = false, saving = false
  let manual
  function persist() {
    if (same(wanted, base.kitchen)) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify({ base, wanted }))
  }

  async function send(path, options) {
    const response = await request('./api/kitchen' + path, { ...options, cache: 'no-store', signal: AbortSignal.timeout(15000) })
    if (response.status === 401) throw Error('login')
    if (response.status === 413) throw Error('full')
    if (!response.ok && response.status !== 409) throw Error('offline')
    if (response.status === 204) return null
    const current = await response.json()
    if (!Number.isSafeInteger(current.version)) throw Error('offline')
    return current
  }

  function accept(server) {
    const { kitchen, copies } = same(base.kitchen, wanted)
      ? { kitchen: server.kitchen } : mergeKitchen(base.kitchen, wanted, server.kitchen)
    const changed = !same(kitchen, wanted)
    base = server
    wanted = kitchen
    persist()
    if (changed) {
      if (manual) manual.changed = true
      apply(structuredClone(kitchen), copies)
    }
  }

  // A poll or save already in flight may predate the pull. Queue one fresh
  // read behind it, sharing the eventual result with any repeated pulls.
  function refresh() {
    if (manual) return manual.promise
    if (!base || busy()) return Promise.resolve('deferred')
    const job = { changed: false }
    job.promise = new Promise(resolve => { job.finish = resolve })
    manual = job
    void sync()
    return job.promise
  }

  async function sync() {
    if (!base || running) return
    running = true
    const pull = manual
    let checked = false, outcome = 'deferred'
    try {
      if ((pull || same(base.kitchen, wanted)) && !busy()) {
        const remote = await send('?since=' + base.version)
        if (!busy()) {
          if (remote) accept(remote)
          checked = true
        }
      }
      while (!same(base.kitchen, wanted)) {
        saving = true
        status('saving')
        const sent = { version: base.version, kitchen: wanted }
        const result = await send('', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent)
        })
        if (result.kitchen) {
          if (busy()) { retry = true; break }
          accept(result)
        } else {
          base = { version: result.version, kitchen: sent.kitchen }
          persist()
        }
      }
      if (!retry) {
        status('')
        if (pull && checked) outcome = pull.changed ? 'updated' : 'current'
      }
    } catch (error) {
      outcome = ['login', 'full'].includes(error.message) ? error.message : 'offline'
      status(outcome)
    } finally {
      saving = false
      running = false
      if (retry) {
        retry = false
        setTimeout(sync, 1200)
      }
      if (pull) {
        manual = undefined
        pull.finish(outcome)
      } else if (manual) void sync()
    }
  }

  return {
    async start() {
      const pending = JSON.parse(storage.getItem(key))
      const server = await send('')
      base = pending?.base ?? server
      wanted = pending?.wanted ?? server.kitchen
      if (pending) accept(server)
      return structuredClone(wanted)
    },
    save(data) {
      if (!base) throw Error('No shared cookbook loaded.')
      const previous = wanted
      wanted = JSON.parse(JSON.stringify(shared(data)))
      try { persist() } catch (error) { wanted = previous; throw error }
      if (!same(base.kitchen, wanted)) void sync()
    },
    sync, refresh,
    pending: () => !!base && (saving || !same(base.kitchen, wanted))
  }
}
