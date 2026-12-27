// Verifies the admin cost comparisons, UTC ranges, forecasts and spending warnings.
import test from 'node:test'
import assert from 'node:assert/strict'
import { costReport, warningState } from '../frontend/cost-report.js'

const group = (task, model, usd, effort = 'low') =>
  ({ task, model, calls: 1, priced: 1, usd, effort, quality: null })
const translation = group('translate', 'gpt-6-luna', 0.00025, 'medium')
const cover = { ...group('cover', 'gpt-image-2', 0.02, null), quality: 'low' }
const empty = () => ({ today: '2024-03-03', since: '2024-03-01', estimates: {}, billing: { days: {} } })

test('daily estimates, model charges and task settings reconcile separately at sub-cent precision', () => {
  const data = empty()
  data.estimates = {
    '2024-03-01': { groups: [translation, cover], recipes: 1 },
    '2024-03-02': { groups: [translation, { ...translation, effort: 'low' }], recipes: 1 },
    '2024-03-03': { groups: [group('photo', 'gpt-6-luna', 0.00011)] }
  }
  data.billing.days = {
    '2024-03-01': { usd: 0.022, models: [{ model: 'gpt-6-luna', usd: 0.002 }, { model: 'gpt-image-2', usd: 0.02 }] },
    '2024-03-02': { usd: -0.001, models: [{ model: null, usd: -0.001 }] },
    '2024-03-03': { usd: 0.002, models: [{ model: 'gpt-other', usd: 0.002 }] }
  }
  const report = costReport(data, 'month')
  assert.equal(report.total.calls, 5)
  assert.equal(report.total.perRecipe, 0.01043)
  assert.equal(report.total.estimate, 0.02086)
  assert.equal(report.total.actual, 0.023)
  assert.equal(report.total.difference, 0.00214)
  assert.equal(report.today.difference, 0.00189)
  assert.equal(report.features.find(row => row.name === 'translate').calls, 3)
  assert.equal(report.settings.find(row => row.effort === 'medium').calls, 2)
  assert.equal(report.settings.find(row => row.quality === 'low').calls, 1)
  assert.equal(report.models.find(row => row.name === 'gpt-6-luna').calls, 4)
  assert.equal(report.models.find(row => row.name === 'gpt-other').calls, 0)
  assert.equal(report.models.find(row => row.name === null).actual, -0.001)
  assert.equal(report.forecastActual, true)
  assert.equal(report.forecast, 0.021 * 31 / 2)
})

test('unpriced and legacy calls cannot create a zero charge or a misleading comparison', () => {
  const data = empty()
  data.estimates = {
    '2024-02-29': { legacy: 3 },
    '2024-03-01': { groups: [{ ...translation, priced: 0, usd: 0 }] },
    '2024-03-02': { groups: [cover], legacy: 1, recipes: 2 }
  }
  data.billing.days = { '2024-02-29': { usd: 0.05 }, '2024-03-02': { usd: 0 } }
  const report = costReport(data, '7')
  assert.equal(report.selection.length, 7)
  assert.equal(report.selection.at(-3).estimate, null)
  assert.equal(report.selection.at(-2).difference, null)
  assert.equal(report.total.calls, 6)
  assert.equal(report.total.priced, 1)
  assert.equal(report.last.estimate, null)
  assert.equal(report.last.actual, 0.05)
  assert.equal(report.month.actual, 0)
  assert.equal(report.month.estimate, 0.02)
  assert.equal(report.month.perRecipe, null)
  assert.equal(report.total.difference, null)
  assert.equal(report.forecast, null)
})

test('unknown days stay blank and forecasts use a single source across completed UTC days', () => {
  const data = empty()
  data.estimates['2024-03-02'] = { groups: [cover] }
  data.estimates['2024-03-03'] = { groups: [cover, cover] }
  data.billing.days['2024-03-01'] = { usd: 0.11 }
  const report = costReport(data)
  assert.equal(report.selection.length, 30)
  assert.equal(costReport(data, '90').selection.length, 90)
  assert.equal(costReport(data, 'last').selection.length, 29)
  assert.equal(report.selection[0].estimate, null)
  assert.equal(report.selection.at(-3).estimate, 0)
  assert.equal(report.total.tracked, 3)
  assert.equal(report.total.reported, 1)
  assert.equal(report.today.actual, null)
  assert.equal(report.today.estimate, 0.04)
  assert.equal(report.forecastActual, false)
  assert.equal(report.forecast, 0.31)
  assert.equal(costReport({ ...data, today: '2024-03-01' }).forecast, null)
  const jan = costReport({ ...empty(), today: '2025-01-01' }, 'last')
  assert.equal(jan.selection[0].date, '2024-12-01')
  assert.equal(jan.selection.at(-1).date, '2024-12-31')
})

test('monthly warning compares USD to cents and never adds official spend to estimates', () => {
  const month = { actual: 0.1, estimate: 0.13 }
  assert.equal(warningState(month, null), null)
  assert.equal(warningState(month, 20).reached, false)
  assert.deepEqual(warningState(month, 13), { actual: false, spent: 0.13, limit: 0.13, reached: true })
  assert.deepEqual(warningState(month, 10), { actual: true, spent: 0.1, limit: 0.1, reached: true })
  assert.equal(warningState({ actual: null, estimate: 0.25 }, 20).reached, true)
  assert.equal(warningState({ actual: null, estimate: null }, 20).reached, false)
})
