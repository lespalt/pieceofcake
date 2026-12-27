// Tests how serving changes affect quantities in ingredients and cooking instructions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ingredientLabel } from '../frontend/ingredient-display.js'
import { convertUnits, scaleIngredient, scaleInstruction } from '../frontend/units.js'

test('scaling uses the original amount, preserving the ingredient order and alternatives', () => {
  for (const [line, expected] of [
    ['4 oz (115 g) butter', '8 oz (230 g) butter'],
    ['sugar — 1 cup (200 g)', 'sugar — 2 cups (400 g)'],
    ['1/4 tsp. (2.5 mL) vanilla extract', '½ tsp. (5 mL) vanilla extract'],
    ['1 shot (4 Tbs; 60 mL) coffee', '2 shot (8 Tbs; 120 mL) coffee'],
    ['2 large (100 g) eggs', '4 large (200 g) eggs'],
    ['3/4 tsp Salz (oder 1/2 tsp Tafelsalz)', '1½ tsp Salz (oder 1 tsp Tafelsalz)'],
    ['1 lb. Lachs (siehe Hinweis 1)', '2 lb. Lachs (siehe Hinweis 1)'],
    ['200g butter', '400g butter'],
    ['1 000 g de farine', '2000 g de farine'],
    ['1 000–1 250 g de farine', '2000–2500 g de farine'],
    ['Eggs — 2', 'Eggs — 4'],
    ['  1 1/2 lemons  ', '  3 lemons  '],
    ['1-1/2 teaspoons', '3 teaspoons'],
    ['1 ⁄ 3 cup sugar', '⅔ cup sugar'],
    ['1½–2 EL Öl', '3–4 EL Öl'],
    ['½–1 avocado', '1–2 avocado'],
    ['1 to 2 tbsp butter', '2 to 4 tbsp butter'],
    ['½ lb–1 lb', '1 lb–2 lb'],
    ['1 à 2 cuillères à thé d’ail', '2 à 4 cuillères à thé d’ail'],
    ['1 bis 2 TL Salz', '2 bis 4 TL Salz'],
    ['two cups of milk', '4 cups of milk'],
    ['une tasse de lait', '2 tasses de lait'],
    ['drei Eier', '6 Eier'],
  ]) assert.equal(scaleIngredient(line, 2), expected)
})

test('fractional servings display in the chosen language and unit system', () => {
  assert.equal(scaleIngredient('1,5 kg Äpfel', 1.5), '2,25 kg Äpfel')
  assert.equal(scaleIngredient('1 egg', 1 / 3), '⅓ egg')
  assert.equal(scaleIngredient('2 cups of flour', 0.5), '1 cup of flour')
  assert.equal(ingredientLabel(scaleIngredient('1.5 kg flour', 0.75), 'en', 'cups'), 'Flour — 39.7 oz')
  assert.equal(ingredientLabel(scaleIngredient('1 cup (200 g) sugar', 1.5), 'en', 'metric'),
    'Sugar — 300 g (1½ cups)')
  assert.equal(ingredientLabel(scaleIngredient('1/4 tsp. (1.5 g) salt', 0.5), 'fr', 'metric'),
    'Sel — 0,75 g (⅛ c. à thé)')
  assert.equal(ingredientLabel(scaleIngredient('2 eggs', 1.5), 'de'), 'Eier — 3')
  assert.equal(ingredientLabel(scaleIngredient('1 shot (4 Tbs; 60 mL) espresso', 2), 'de'),
    'Espresso — 2 Shots (8 EL; 120 mL)')
})

test('package sizes and product details stay fixed when the number of packages changes', () => {
  for (const [line, expected] of [
    ['2 cans (400 g each) tomatoes', '4 cans (400 g each) tomatoes'],
    ['2 cans of tomatoes (400 g)', '4 cans of tomatoes (400 g)'],
    ['2 (14 oz) cans of tomatoes', '4 (14 oz) cans of tomatoes'],
    ['2 x 400 g tomatoes', '4 x 400 g tomatoes'],
    ['2 × 400 g tomatoes', '4 × 400 g tomatoes'],
    ['2x400g tomatoes', '4x400g tomatoes'],
    ['2 Dosen à 400 g Tomaten', '4 Dosen à 400 g Tomaten'],
    ['2 boîtes de 400 g de tomates', '4 boîtes de 400 g de tomates'],
    ['1 L milk, 2% fat', '2 L milk, 2% fat'],
    ['2 lemons, cut into 8 wedges', '4 lemons, cut into 8 wedges'],
  ]) assert.equal(scaleIngredient(line, 2), expected)
})

test('skip unsupported, ambiguous and non-culinary amounts and restore the exact original', () => {
  for (const line of ['salt to taste', 'Paprika', '7-Up', '1/0 cup milk', '1,000 mL', '2% milk',
    '2 % milk', '350 °F', '15 minutes', '8 cm', '8 x 8 inch pan', '14 oz can tomatoes',
    '100 g per person', 'salt — to taste', '3-inch stick of cinnamon', '']) {
    assert.equal(scaleIngredient(line, 1.5), line)
  }
  for (const factor of [1, 0, -1, NaN, Infinity, undefined]) {
    const line = 'one cup of flour (110 g)'
    assert.equal(scaleIngredient(line, factor), line)
    assert.equal(scaleInstruction('Add 1/2 tsp salt.', factor), 'Add 1/2 tsp salt.')
  }
})

test('only explicit food measures change in directions without an ingredient list', () => {
  const step = '1. Beat 2 eggs and ½ cup milk in a 2 L bowl. Bake at 350°F for 20–25 minutes in a 9 × 13 inch pan.'
  assert.equal(scaleInstruction(step, 2),
    '1. Beat 2 eggs and 1 cup milk in a 2 L bowl. Bake at 350°F for 20–25 minutes in a 9 × 13 inch pan.')
  assert.equal(scaleInstruction('Add 2 cans (400 g each), 1 tbsp at a time.', 3),
    'Add 2 cans (400 g each), 1 tbsp at a time.')
  assert.equal(scaleInstruction('Ajouter 1 c. à soupe de sucre et 125 mL de lait.', 2),
    'Ajouter 2 c. à soupe de sucre et 250 mL de lait.')
  assert.equal(scaleInstruction('1–2 TL Salz und 20 g Butter 5 Minuten erhitzen.', 1.5),
    '1½–3 TL Salz und 30 g Butter 5 Minuten erhitzen.')
  assert.equal(convertUnits(scaleInstruction('Add 2 tbsp water. Bake at 350°F.', 0.5), 'metric'),
    'Add 15 mL water. Bake at 177°C.')
})

test('counted ingredients in directions require a complete matching ingredient line', () => {
  const ingredients = ['2 eggs', '1 cup milk', '3 large lemons', '2 minutes', '30 cm']
  assert.equal(scaleInstruction('Beat 2 eggs and 1 cup milk for 2 minutes in a 30 cm pan.', 2, ingredients),
    'Beat 4 eggs and 2 cups milk for 2 minutes in a 30 cm pan.')
  assert.equal(scaleInstruction('Beat 2 eggs. Juice 3 large lemons.', 1.5, ['Eggs — 2', '3 large lemons']),
    'Beat 3 eggs. Juice 4½ large lemons.')
  assert.equal(scaleInstruction('Die 2 Eier schlagen.', 2, ['2 Eier']), 'Die 4 Eier schlagen.')
  assert.equal(scaleInstruction('Fouetter 2 œufs.', 2, ['Œufs — 2']), 'Fouetter 4 œufs.')
  const unknown = 'Step 2. Beat 1 egg. Reserve 2 egg whites, 2 eggshells and 3 lemons. Cut 2 pieces.'
  assert.equal(scaleInstruction(unknown, 2, ingredients), unknown)
})

test('known counted nouns keep their language and agree with the new quantity', () => {
  assert.equal(scaleInstruction('Beat 2 eggs and add 200 g flour.', 0.5, ['2 eggs']), 'Beat 1 egg and add 100 g flour.')
  assert.equal(scaleInstruction('Chop 1 onion and 1 tomato.', 2, ['1 onion', '1 tomato']), 'Chop 2 onions and 2 tomatoes.')
  assert.equal(scaleInstruction('2 Eier schlagen.', 0.5, ['2 Eier']), '1 Ei schlagen.')
  assert.equal(scaleInstruction('Fouetter 2 œufs.', 0.5, ['Œufs — 2']), 'Fouetter 1 œuf.')
  assert.equal(ingredientLabel(scaleIngredient('2 eggs', 0.5), 'de'), 'Ei — 1')
})
