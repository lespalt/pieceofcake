// Tests ingredient names, amounts, units and alternatives in localized views and edits.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ingredientInput, ingredientLabel, ingredientParts } from '../frontend/ingredient-display.js'
import { lookup, substitute } from '../frontend/ingredients.js'

test('dictated ingredients place common spoken quantities after the name', () => {
  assert.equal(ingredientLabel('two cups of milk','en'), 'Milk — 2 cups')
  assert.equal(ingredientLabel('une tasse de lait','de','metric'), 'Milch — 250 mL')
  assert.equal(ingredientLabel('drei Eier','fr'), 'Œufs — 3')
  assert.equal(ingredientLabel('a pinch of salt','en'), 'Salt — 1 pinch')
})

test('editor order preserves the spelling, quantities and alternatives of imported ingredients', () => {
  for (const [amount, name] of [
    ['4 oz (115 g)', 'unsalted butter'],
    ['1 cup (200 g)', 'sugar'],
    ['1/4 tsp. (2.5 mL)', 'vanilla extract'],
    ['1 shot (4 Tbs; 60 mL)', 'fresh brewed espresso or very strong coffee'],
    ['2 large (100 g)', 'eggs'],
    ['1/3 cup (80 g)', 'Hershey’s cocoa powder'],
    ['1/4 tsp. (1.5 g)', 'table salt'],
    ['1 lb.', 'Lachs (siehe Hinweis 1)'],
    ['3/4 tsp', 'grobes koscheres Salz (oder 1/2 tsp Tafelsalz)'],
    ['1 1/2', 'lemons'],
    ['½–1', 'avocado'],
    ['200g', 'butter'],
    ['2,5 kg', 'Kartoffeln'],
    ['1½–2 EL', 'Olivenöl'],
  ]) {
    const raw = amount + ' ' + name
    const shown = name + ' — ' + amount
    assert.deepEqual(ingredientParts(raw), { name, amount })
    assert.equal(ingredientLabel(raw, 'original', 'metric'), shown)
    assert.equal(ingredientLabel(shown), shown)
    assert.equal(ingredientInput(shown), raw)
  }
})

test('provided weights and measures take priority over recalculation', () => {
  assert.equal(ingredientLabel('1 cup (200 g) sugar', 'en', 'metric'), 'Sugar — 200 g (1 cup)')
  assert.equal(ingredientLabel('115 g (4 oz) butter', 'de', 'cups'), 'Butter — 4 oz (115 g)')
  assert.equal(ingredientLabel('1 shot (4 Tbs; 60 mL) espresso', 'de', 'metric'), 'Espresso — 1 Shot (4 EL; 60 mL)')
  assert.equal(ingredientLabel('1/4 tsp. (1.5 g) salt', 'en', 'metric'), 'Salt — 1.5 g (1/4 tsp)')
  assert.equal(ingredientLabel('1/4 tsp. (1.5 g) salt', 'fr', 'metric'), 'Sel — 1,5 g (1/4 c. à thé)')
})

test('localizes note references and displays measured alternatives by name inside parentheses', () => {
  const line = '3/4 tsp Salz (oder 1/2 tsp Zucker)'
  assert.equal(ingredientLabel(line, 'en'), 'Salt (or Sugar — 1/2 tsp) — 3/4 tsp')
  assert.equal(ingredientLabel(line, 'fr', 'metric'), 'Sel (ou Sucre — 2,5 mL) — 3,75 mL')
  assert.equal(ingredientLabel(line, 'de'), 'Salz (oder Zucker — 1/2 TL) — 3/4 TL')
  assert.equal(ingredientLabel('1 lb. Lachs (siehe Hinweis 1)', 'en'), 'Salmon (see note 1) — 1 lb')
  assert.equal(ingredientLabel('1 lb salmon (see note 1)', 'fr'), 'Saumon (voir note 1) — 1 lb')
  assert.equal(ingredientLabel('1 lb saumon (voir la note 1)', 'de'), 'Lachs (siehe Hinweis 1) — 1 lb')
})

test('names and units switch languages without leaving a connector behind', () => {
  assert.equal(ingredientLabel('1 cup of milk', 'fr'), 'Lait — 1 tasse')
  assert.equal(ingredientLabel("1 c. à thé d'huile d'olive", 'de'), 'Olivenöl — 1 TL')
  assert.equal(ingredientLabel('2 c. à soupe de sucre', 'en'), 'Sugar — 2 tbsp')
  assert.equal(ingredientLabel('15 ml d’huile d’olive', 'fr', 'cups'), 'Huile d’olive — 1 c. à soupe')
  assert.equal(ingredientLabel('1 tbsp brauner Zucker', 'de'), 'Brauner Zucker — 1 EL')
  assert.equal(ingredientLabel('1 lb. Lachs (siehe Hinweis 1)', 'de', 'metric'), 'Lachs (siehe Hinweis 1) — 454 g')
  assert.equal(ingredientLabel('2-3 tsp salt', 'fr', 'metric'), 'Sel — 10–15 mL')
  assert.equal(ingredientLabel('2 gousses d’ail', 'en'), 'Garlic cloves — 2')
  assert.equal(ingredientLabel('3 Äpfel', 'fr'), 'Pommes — 3')
  assert.equal(ingredientLabel('2 cans of tomatoes', 'de'), 'Tomaten — 2 Dosen')
  assert.equal(ingredientLabel('1 tasse de la farine'), 'farine — 1 tasse')
})

test('does not drop notes and quantity-free names or normalize partial edits', () => {
  for (const line of ['salt', 'Paprika', '7-Up', '2% milk', 'salt — to taste', '', '1 cup', '1/0 cup sugar']) {
    assert.deepEqual(ingredientParts(line), { name: line, amount: '' })
  }
  for (const line of ['Milk — ', 'Milk — 1 cu', 'Milk — 1 cup (', '1 egg — 2', 'Salt — 1 pinch more']) {
    assert.equal(ingredientInput(line), line)
  }
  assert.deepEqual(ingredientParts('1 cup (packed) sugar'), { name: '(packed) sugar', amount: '1 cup' })
  assert.equal(ingredientLabel('salt', 'fr'), 'Sel')
})

test('name-first edits work with the existing lookup and substitution flow', () => {
  const raw = ingredientInput('cilantro, chopped — 1 bunch')
  assert.equal(lookup(raw).en, 'cilantro')
  assert.equal(ingredientLabel(substitute(raw, 'parsley'), 'fr'), 'Persil, chopped — 1 botte')
  assert.equal(ingredientInput('Tomatoes - 2 cans'), '2 cans Tomatoes')
  assert.equal(ingredientInput('Salt — 1 - 2 tsp'), '1 - 2 tsp Salt')
  assert.equal(ingredientInput('Sugar—2 tbsp'), '2 tbsp Sugar')
  assert.equal(ingredientInput('Pepper — freshly ground — 1 pinch'), '1 pinch Pepper — freshly ground')
})
