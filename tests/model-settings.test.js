// Tests model selection, compatible inference settings and restoring defaults in the admin form.
import test from 'node:test'
import assert from 'node:assert/strict'
import { modelSettings } from '../frontend/model-settings.js'

const models = { text: 'luna', photo: 'luna', link: 'luna', translate: 'luna', cover: 'flare' }
const efforts = { text: 'low', photo: 'low', link: 'low', translate: 'medium' }
const text = { kind: 'text', vision: true, efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'] }
const image = { kind: 'cover', qualities: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'] }
const saved = {
  models, defaults: models, efforts, defaultEfforts: efforts, quality: 'low', defaultQuality: 'low',
  capabilities: { luna: text, flare: image }
}
const catalog = {
  text: ['luna', 'plain', 'limited', 'nonvisual', 'unknown'], cover: ['flare', 'basic'],
  capabilities: {
    ...saved.capabilities,
    plain: { ...text, efforts: [] }, limited: { ...text, efforts: ['medium', 'high'] },
    nonvisual: { ...text, vision: false }, basic: { ...image, qualities: ['auto', 'low', 'medium', 'high'] }
  }
}

test('model list refresh keeps unsaved settings and omits unverified or incompatible models', () => {
  const draft = modelSettings(saved)
  assert.equal(draft.changed(), false)
  assert.deepEqual(draft.choices('text').ids, ['luna'])
  draft.values.efforts.translate = 'high'
  draft.refresh(catalog)
  assert.equal(draft.changed(), true)
  assert.deepEqual(draft.choices('text').ids, ['luna', 'plain', 'limited', 'nonvisual'])
  assert.deepEqual(draft.choices('photo').ids, ['luna', 'plain', 'limited'])
  assert.deepEqual(draft.choices('cover').ids, ['flare', 'basic'])
  draft.refresh({ ...catalog, text: ['plain'] })
  assert.deepEqual(draft.choices('translate'), { ids: ['luna', 'plain'], missing: true })
  assert.equal(draft.values.efforts.translate, 'high')
  assert.equal(saved.efforts.translate, 'medium')
})

test('changing models removes unsupported controls and only changes the selected task', () => {
  const draft = modelSettings(saved)
  draft.refresh(catalog)
  draft.choose('translate', 'plain')
  assert.deepEqual(draft.levels('translate'), [])
  assert.deepEqual(draft.values.efforts, { text: 'low', photo: 'low', link: 'low' })
  draft.choose('translate', 'luna')
  assert.equal(draft.values.efforts.translate, 'medium')
  draft.choose('photo', 'limited')
  assert.deepEqual(draft.levels('photo'), ['medium', 'high'])
  assert.equal(draft.values.efforts.photo, 'medium')
  draft.values.efforts.photo = 'high'
  draft.choose('photo', 'luna')
  assert.equal(draft.values.efforts.photo, 'high')
  draft.values.quality = 'max'
  draft.choose('cover', 'basic')
  assert.deepEqual(draft.levels('cover'), ['auto', 'low', 'medium', 'high'])
  assert.equal(draft.values.quality, 'low')
  assert.equal(draft.values.efforts.cover, undefined)
  assert.equal(draft.values.efforts.text, 'low')
})

test('defaults restore models, effort and quality together, even offline with an old selection', () => {
  const draft = modelSettings({ ...saved, models: { ...models, text: 'legacy' },
    efforts: { photo: 'high', link: 'none', translate: 'max' }, quality: 'medium' })
  assert.deepEqual(draft.levels('text'), [])
  assert.equal(draft.changed(), false)
  draft.reset(true)
  assert.ok(draft.changed())
  assert.deepEqual(draft.values, { models, efforts, quality: 'low' })
  assert.deepEqual(draft.levels('text'), text.efforts)
})
