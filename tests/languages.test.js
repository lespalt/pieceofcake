// Tests language preferences, instruction detection and saved translations in steps and diagrams.
import test from 'node:test'
import assert from 'node:assert/strict'
import { identify, renderDirections } from '../frontend/directions.js'
import {
  aisleLabel, directionLanguage, language, region, setPreferences, setRegion, t, yieldLabel
} from '../frontend/i18n.js'
import { localize, lookup, aisles } from '../frontend/ingredients.js'
import { convertUnits } from '../frontend/units.js'
import { makeRecipe, readKitchen } from '../frontend/model.js'

test('switches the language while preserving stored recipes, units and grocery aisle keys', () => {
  const { recipes: [recipe], units } = readKitchen({
    recipes: [{ id: 'a', name: 'Crêpes', ingredients: ['1 cup milk'], instructions: 'Mix well.' }],
    units: 'metric'
  })
  const items = makeRecipe([], recipe)
  const { name } = items[0]
  const aisle = lookup(name).aisle
  const label = country => convertUnits(localize(name, country), units, country)
  setRegion('ca')
  assert.equal(t('Recipes', 'Recettes'), 'Recettes')
  assert.equal(directionLanguage('ca'), 'fr')
  assert.equal(yieldLabel('2 servings'), '2 portions')
  assert.equal(yieldLabel('Serves 4–6'), '4–6 portions')
  assert.equal(label('ca'), '250 mL de lait')
  assert.equal(aisleLabel(aisle), 'Produits laitiers et œufs')
  assert.ok(aisles.every(aisle => aisleLabel(aisle) !== aisle))
  setRegion('de')
  assert.equal(t('Recipes', 'Recettes'), 'Recipes')
  assert.equal(directionLanguage('de'), 'en')
  assert.equal(yieldLabel('1 portion'), '1 serving')
  assert.equal(yieldLabel('12 muffins'), '12 muffins')
  assert.equal(label('de'), '250 mL Milch')
  assert.equal(aisleLabel(aisle), 'Dairy & eggs')
  assert.equal(recipe.steps[0].text, 'Mix well.')
  assert.equal(items[0].name, '1 cup milk')
  assert.equal(recipe.name, 'Crêpes')
})

test('recognizes short cooking steps in all three source languages', () => {
  for (const [language, examples] of Object.entries({
    en: ['Stir well.', 'Bake for 25 minutes.', 'Salt and pepper to taste.', 'Pour in the cream.', 'Whisk briefly.'],
    de: ['Zitrone auspressen.', 'Servieren.', 'Mit Quark und Zucker verrühren.', 'Den Backofen vorheizen.', 'Die Eier verquirlen.'],
    fr: ['Ajouter les œufs.', 'Mélangez bien.', 'Saler.', 'Pour la sauce, chauffer la crème.', 'Cuire 20 minutes à 180 °C.']
  })) {
    for (const text of examples) assert.equal(identify(text), language, text)
  }
  assert.equal(identify('10 min.', 'fr'), 'fr')
})

test('detects longer directions even without common cooking keywords', () => {
  assert.equal(identify('Nach sieben bis zehn Sekunden vorsichtig wenden.', 'en'), 'de')
  assert.equal(identify('Lorsque le chocolat devient brillant, retirer du feu.', 'en'), 'fr')
})

test('uses a single language for the app and recipes independent of shopping country', () => {
  try {
    setPreferences({ region: 'ca', language: 'de', ingredientLanguage: 'en' })
    assert.deepEqual([region(), language()], ['ca', 'de'])
    assert.equal(t('Recipes', 'Recettes'), 'Rezepte')
    assert.equal(t('Recipes', 'Recettes', 'Kochbuch'), 'Kochbuch')
    assert.equal(t('Delete “Gâteau”?', 'Supprimer « Gâteau »?'), '„Gâteau“ löschen?')
    assert.equal(yieldLabel('1 serving'), '1 Portion')
    assert.equal(yieldLabel('Pour 2 personnes'), '2 Portionen')
    assert.equal(yieldLabel('12 muffins'), '12 muffins')
    assert.equal(aisleLabel('Dairy & eggs'), 'Milchprodukte und Eier')
    assert.ok(aisles.every(aisle => aisleLabel(aisle) !== aisle))
    setPreferences({ region: 'de', language: 'fr', ingredientLanguage: 'de' })
    assert.deepEqual([region(), language()], ['de', 'fr'])
    assert.equal(yieldLabel('Für 1 Person'), '1 portion')
    assert.equal(yieldLabel('Für 2–3 Personen'), '2–3 portions')
  } finally {
    setRegion('de')
  }
})

function renderedSteps(steps, language, options) {
  const items = []
  const list = { replaceChildren() { items.length = 0 }, append(item) { items.push(item) } }
  globalThis.document = {
    querySelector: key => { assert.equal(key, '#method'); return list },
    createElement: tag => tag === 'li' ? { append(label) { this.label = label } } : {}
  }
  try {
    let diagram
    renderDirections(steps, language, 'cups', values => { diagram = values }, options)
    if (!steps.length) assert.equal(items[0].className, 'hint')
    const labels = items.filter(item => item.className !== 'hint').map(item => item.label)
    assert.deepEqual(diagram, labels.map(label => label.textContent))
    return labels.map(label => [label.lang, label.textContent])
  } finally { delete globalThis.document }
}

test('the method and diagram use saved recipe translations, then legacy step translations', () => {
  const steps = [{ text: 'Add 250 mL milk.', translations: { de: '250 mL Milch hinzufügen.', fr: 'Ancienne traduction.' } }]
  const original = structuredClone(steps)
  assert.deepEqual(renderedSteps(steps, 'de'), [['de', '1 Tasse Milch hinzufügen.']])
  assert.deepEqual(renderedSteps(steps, 'fr', {
    translation: { steps: ['Ajouter 250 mL de lait.'] }, factor: 2
  }), [['fr', 'Ajouter 2 tasses de lait.']])
  assert.deepEqual(renderedSteps(steps, 'en'), [['en', 'Add 1 cup milk.']])
  assert.deepEqual(renderedSteps([], 'de'), [])
  assert.deepEqual(steps, original)
})

test('missing or mislabeled translations keep the original words and source language', () => {
  const text = 'Die Gewürze in einer kleinen Schüssel vermischen.'
  const steps = [
    { text, translations: { en: text } },
    { text: 'Ajouter 250 mL de lait.' }
  ]
  assert.deepEqual(renderedSteps(steps, 'en'), [
    ['de', text],
    ['fr', 'Ajouter 1 tasse de lait.']
  ])
})

test('directions keep their own grammar when converting measures to French', () => {
  const line = 'Réserver 250 mL pour la sauce. Ajouter 5 mL de vanille et 15 mL au besoin.'
  assert.equal(convertUnits(line, 'cups', 'ca', { prose: true }),
    'Réserver 1 tasse pour la sauce. Ajouter 1 c. à thé de vanille et 1 c. à soupe au besoin.')
})
