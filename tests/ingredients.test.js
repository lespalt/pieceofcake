// Checks ingredient lookup, regional names, grocery aisles and substitutions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aisles, localize, lookup, searchIngredients, substitute } from '../frontend/ingredients.js'

test('all directory entries and swap suggestions resolve in all three languages', () => {
  const entries = searchIngredients('')
  assert.ok(entries.length > 200)
  assert.equal(aisles.at(-1), 'Other')
  for (const entry of entries) {
    assert.ok(aisles.includes(entry.aisle))
    for (const language of ['ca', 'de', 'en']) {
      assert.deepEqual(lookup(entry[language]), entry)
      assert.equal(localize(entry.en, language), entry[language])
      assert.equal(localize(entry[language], 'en'), entry.en)
    }
    for (const name of entry.substitutes) {
      assert.equal(lookup(name).en, name)
    }
  }
})

test('compound names take priority over single words and raw ingredients', () => {
  for (const [line, de, aisle] of [
    ['4 cups chicken stock', 'Hühnerbrühe', 'Pantry'],
    ['¾ cup peanut butter', 'Erdnussbutter', 'Pantry'],
    ['1 cup cream cheese', 'Frischkäse', 'Dairy & eggs'],
    ['1 tsp garlic powder', 'Knoblauchpulver', 'Herbs & spices'],
    ['2 tbsp tomato paste', 'Tomatenmark', 'Pantry'],
    ['2 cups all-purpose flour', 'Weizenmehl', 'Baking'],
    ['2 tsp baking soda', 'Natron', 'Baking'],
    ['2 tsp baking powder', 'Backpulver', 'Baking'],
    ['3 tbsp red pepper flakes', 'Chiliflocken', 'Herbs & spices'],
    ['1 Paprika', 'Paprika', 'Produce'],
    ['1 tbsp paprika', 'Paprikapulver', 'Herbs & spices'],
  ]) {
    assert.equal(lookup(line).de, de, line)
    assert.equal(lookup(line).aisle, aisle, line)
  }
})

test('cake names and baking products are matched as whole terms', () => {
  assert.equal(localize('2 cakes', 'ca'), '2 gâteaux')
  assert.equal(localize('gateau', 'de'), 'Kuchen')
  assert.equal(localize('lemon cake', 'de'), 'Zitronenkuchen')
  assert.equal(localize('chocolate cake', 'ca'), 'gâteau au chocolat')
  assert.equal(lookup('1 cup cake flour').aisle, 'Baking')
  assert.equal(localize('mélange à gâteau', 'en'), 'cake mix')
})

test('regional naming preserves units, plurals and notes and respects original mode', () => {
  const line = '2 ½ cups scallions, finely sliced'
  assert.equal(localize(line, 'original'), line)
  assert.equal(localize(line, 'ca'), '2 ½ cups oignons verts, finely sliced')
  assert.equal(localize(line, 'en'), '2 ½ cups green onions, finely sliced')
  assert.equal(localize(line, 'de'), '2 ½ cups Frühlingszwiebeln, finely sliced')
  assert.equal(localize('200g Kartoffeln', 'ca'), '200g pommes de terre')
  assert.equal(localize('1 tbsp fresh coriander', 'de'), '1 tbsp Koriander')
  assert.equal(localize('3 Äpfel', 'ca'), '3 pommes')
  assert.equal(localize('250 ml Sahne', 'ca'), '250 ml crème')
  assert.equal(localize('2 Zucchini', 'ca'), '2 courgettes')
})

test('Québec names, accents, ligatures and apostrophes', () => {
  for (const [en, ca] of [
    ['blueberries', 'bleuets'], ['milk', 'lait'], ['baking powder', 'poudre à pâte'],
    ['cilantro', 'coriandre'], ['brown sugar', 'cassonade'], ['ground beef', 'bœuf haché'],
    ['tomatoes', 'tomates'], ['maple syrup', 'sirop d’érable'], ['eggs', 'œufs'],
    ['bell pepper', 'poivron'], ['mushrooms', 'champignons'], ['canola oil', 'huile de canola'],
  ]) {
    assert.equal(localize(en, 'ca'), ca)
    assert.equal(localize(ca, 'en'), en)
  }
  assert.equal(lookup('200 g BOEUF HACHE').de, 'Rinderhackfleisch')
  assert.equal(lookup('4 oeufs').en, 'egg')
  assert.equal(lookup("1 c. à thé d'huile d'olive").de, 'Olivenöl')
  assert.equal(lookup('2 cuillères à café de cannelle').de, 'Zimt')
  assert.equal(lookup('1 c. à soupe de poudre à pâte').de, 'Backpulver')
  assert.equal(lookup('thé').de, 'Tee')
})

test('French articles are handled separately from units and compound names', () => {
  assert.equal(localize('du lait', 'de'), 'Milch')
  assert.equal(localize('des œufs', 'de'), 'Eier')
  assert.equal(localize('de la farine', 'en'), 'flour')
  assert.equal(localize('de l’huile de canola', 'de'), 'Rapsöl')
  assert.equal(localize('1 tasse de lait', 'ca'), '1 tasse de lait')
  assert.equal(localize('1 tasse de lait', 'de'), '1 tasse Milch')
  assert.equal(localize("15 ml d’huile d'olive", 'en'), '15 ml olive oil')
  assert.equal(localize('2 gousses d’ail', 'de'), '2 Knoblauchzehen')
  assert.equal(localize('3 pommes de terre', 'en'), '3 potatoes')
})

test('search covers aliases, umlauts and common keyboard spellings', () => {
  for (const [query, expected] of [
    ['scallion', 'oignon vert'], ['Fruehlingszwiebel', 'oignon vert'],
    ['RAPSÖL', 'huile de canola'], ['créme fraiche', 'crème fraîche'], ['Koriander', 'coriandre'],
    ['poudre a pate', 'poudre à pâte'], ['BOEUF', 'bœuf'], ["d'huile d'olive", 'huile d’olive'],
  ]) {
    assert.ok(searchIngredients(query).some(entry => entry.ca === expected))
  }
  assert.deepEqual(searchIngredients('unobtainium'), [])
})

test('storage hints can override the fresh aisle', () => {
  assert.equal(lookup('200g TK-Spinat').aisle, 'Frozen')
  assert.equal(lookup('1 bag frozen blueberries').aisle, 'Frozen')
  assert.equal(lookup('1 can of tomatoes').aisle, 'Pantry')
  assert.equal(lookup('2 Dosen Thunfisch').aisle, 'Pantry')
  assert.equal(lookup('500 g de bleuets surgelés').aisle, 'Frozen')
  assert.equal(lookup('crevettes congelées').aisle, 'Frozen')
  assert.equal(lookup('1 boîte de maïs').aisle, 'Pantry')
})

test('unknown items keep their original names, even with aisle hints', () => {
  const line = '200 g butterwort'
  assert.equal(lookup(line).aisle, 'Other')
  assert.equal(localize(line, 'de'), line)
  assert.deepEqual(lookup('1 bottle laundry detergent'), {
    en: '', ca: '', de: '', aisle: 'Household', substitutes: [],
  })
})

test('swaps preserve the amount, unit and trailing preparation text', () => {
  assert.ok(lookup('chopped cilantro').substitutes.includes('parsley'))
  assert.equal(substitute('1 bunch cilantro, chopped', 'parsley'), '1 bunch parsley, chopped')
  assert.equal(substitute('1 tsp green onion', 'diced chives'), '1 tsp diced chives')
  assert.equal(substitute('125 g millet, rinsed', 'quinoa'), '125 g quinoa, rinsed')
  assert.equal(substitute('125 g millet', '  '), '125 g millet')
})
