// Combines daily OpenAI charges with separate estimates from hosted recipe requests.
const iso = ms => new Date(ms).toISOString().slice(0, 10)
const utc = day => Date.parse(day + 'T00:00:00Z')
const dayMs = 86400000
const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0)
const money = n => Math.round(n * 1e12) / 1e12

function costDay(data, date) {
  const { groups = [], recipes = 0, legacy = 0 } = data.estimates[date] ?? {}
  const billed = data.billing.days[date]
  const actual = billed?.usd ?? null
  const calls = sum(groups, 'calls') + legacy
  const priced = sum(groups, 'priced')
  const tracked = date >= data.since
  const estimate = !tracked || (calls > 0 && !priced) ? null : money(sum(groups, 'usd'))
  const complete = tracked && calls === priced
  const difference = complete && actual !== null ? money(actual - estimate) : null
  return { date, groups, recipes, calls, priced, legacy, tracked, complete, estimate, actual, difference,
    billedModels: billed?.models ?? [] }
}

function totals(days) {
  const reported = days.filter(d => d.actual !== null).length
  const tracked = days.filter(d => d.tracked).length
  const calls = sum(days, 'calls'), priced = sum(days, 'priced')
  const actual = reported ? money(sum(days, 'actual')) : null
  const estimate = tracked && (!calls || priced) ? money(sum(days, 'estimate')) : null
  const complete = days.every(d => d.complete)
  const recipes = sum(days, 'recipes')
  const difference = complete && actual !== null && reported === days.length ? money(actual - estimate) : null
  // Never extrapolate a bill by filling missing days with estimates.
  return { actual, estimate, reported, tracked, days: days.length, calls, priced, recipes, complete,
    difference, perRecipe: recipes && calls === priced ? estimate / recipes : null }
}

function breakdown(days) {
  const features = new Map(), models = new Map(), settings = new Map()
  function add(map, name, group) {
    if (!map.has(name)) map.set(name, { name, calls: 0, priced: 0, usd: 0, actual: null })
    const row = map.get(name)
    if (group) {
      for (const key of ['calls', 'priced', 'usd']) row[key] += group[key]
    }
    return row
  }
  for (const day of days) {
    for (const group of day.groups) {
      add(features, group.task, group)
      add(models, group.model, group)
      const { task, model, effort, quality } = group
      const row = add(settings, JSON.stringify([task, model, effort, quality]), group)
      Object.assign(row, { task, model, effort, quality })
    }
    for (const { model, usd } of day.billedModels) {
      const row = add(models, model)
      row.actual = money((row.actual ?? 0) + usd)
    }
  }
  function sorted(map) {
    return [...map.values()].sort((a, b) => (b.actual ?? b.usd) - (a.actual ?? a.usd))
  }
  return { features: sorted(features), models: sorted(models), settings: sorted(settings) }
}

export function costReport(data, period = '30') {
  const now = utc(data.today)
  const month = data.today.slice(0, 7)
  const last = iso(utc(month + '-01') - dayMs).slice(0, 7)
  const all = Array.from({ length: 90 }, (_, i) => costDay(data, iso(now - (89 - i) * dayMs)))
  const current = all.filter(d => d.date.startsWith(month))
  const previous = all.filter(d => d.date.startsWith(last))
  const selection = period === 'month' ? current : period === 'last' ? previous : all.slice(-Number(period))
  const ended = current.slice(0, -1)
  const past = totals(ended)
  const monthDays = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() + 1, 0)).getUTCDate()
  const base = past.reported === ended.length ? past.actual : past.complete ? past.estimate : null
  const forecast = base === null ? null : base * monthDays / ended.length
  return { today: totals(current.slice(-1)), month: totals(current), last: totals(previous), forecast,
    forecastActual: past.actual !== null && past.reported === ended.length,
    selection, total: totals(selection), ...breakdown(selection) }
}

export function warningState(month, cents) {
  if (!cents) return null
  const limit = cents / 100
  // The estimate can flag new activity while billing data for today is still arriving.
  const actual = month.actual !== null && (month.actual >= limit || month.actual >= (month.estimate ?? 0))
  const spent = actual ? month.actual : month.estimate
  return { actual, spent, limit, reached: spent !== null && spent >= limit }
}
