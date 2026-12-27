// Tests diagram layout and ingredient dependencies for parallel, incomplete and edited recipes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { diagramPlan } from '../frontend/diagram.js'
import { editableLines, editedSteps } from '../frontend/recipe-editor.js'

const cell = (step, from, until) => ({step, from, until})
const lines = (...steps) => steps.map(text => ({text}))

test('brownies have two full-width setup rows and successive nested groups', () => {
  const ingredients = [
    '4 oz (115 g) unsalted butter', '1 cup (200 g) sugar', '1/4 tsp (2.5 mL) vanilla extract',
    '1 shot (4 Tbs; 60 mL) fresh brewed espresso or very strong coffee', '2 large (100 g) eggs',
    '1/2 cup (80 g) all-purpose flour', "1/3 cup (80 g) Hershey\'s cocoa powder",
    '1/4 tsp (1.3 g) baking soda', '1/4 tsp (1.5 g) table salt'
  ]
  const steps = lines('Butter and flour an 8x8-in pan.', 'Preheat oven to 350°F (170°C).',
    'Melt butter.', 'Mix in sugar, vanilla extract and espresso.', 'Mix in the eggs.',
    'Fold in the dry ingredients.', 'Bake at 350°F (170°C) for 30 to 40 min.')
  const plan = diagramPlan(ingredients, steps)
  assert.deepEqual(plan.headers, [0,1])
  assert.deepEqual(plan.order, [0,1,2,3,4,5,6,7,8])
  assert.deepEqual(plan.columns, [1,4,5,9,9].map((n,i) => [cell(i+2,0,n)]))
  assert.equal(plan.inferred, true)
})

test('salmon and seasonings are prepared separately, then combined with oil', () => {
  const ingredients = ['1 lb. Lachs (siehe Hinweis 1)', '1 tbsp brauner Zucker', '1 tsp Paprikapulver',
    '1 tsp geräuchertes Paprikapulver', '1/2 tsp Chilipulver', '1 tsp Zwiebelpulver',
    '1/2 tsp Knoblauchpulver', '1 tsp Speisestärke', '3/4 tsp grobes koscheres Salz (oder 1/2 tsp Tafelsalz)',
    '2-3 tsp Avocado- oder Olivenöl']
  const steps = lines('Lachs in Würfel schneiden.', 'Die Gewürze in einer kleinen Schüssel vermischen.',
    'Lachswürfel mit Gewürzmischung und Öl vermengen.', 'Bei 400 degrees 8 Minuten garen.', 'Mit einer Gabel prüfen.')
  assert.deepEqual(diagramPlan(ingredients, steps).columns, [
    [cell(0,0,1), cell(1,1,9)], [cell(2,0,10)], [cell(3,0,10)], [cell(4,0,10)]
  ])
})

test('explicit links handle parallel preparations in different languages and later additions', () => {
  const steps = [
    { text: 'Heat the first batch.', ingredientIndexes: [2], inputSteps: [] },
    { text: 'Mix well.', ingredientIndexes: [1], inputSteps: [] },
    { text: 'Stir it into the first batch.', ingredientIndexes: [0], inputSteps: [0] },
    { text: 'Let that cool.', inputSteps: [2] },
    { text: 'Combine.', inputSteps: [1,3] },
    { text: 'Chill.', inputSteps: [4] }
  ]
  assert.deepEqual(diagramPlan(['Chocolat', 'Oeufs', 'Lait'], steps), {
    headers: [], order: [2,0,1], inferred: false,
    columns: [[cell(0,0,1), cell(1,2,3)], [cell(2,0,2)], [cell(3,0,2)], [cell(4,0,3)], [cell(5,0,3)]]
  })
})

test('local fallback separates eggs and butter until folded together', () => {
  const plan = diagramPlan(['Butter', 'Eggs'], lines('Melt butter.', 'Beat eggs.', 'Fold in butter.'))
  assert.deepEqual(plan.columns, [[cell(0,0,1),cell(1,1,2)], [cell(2,0,2)]])
})

test('incomplete recipes leave partial charts, without making up any steps', () => {
  assert.deepEqual(diagramPlan([], lines('Chill.')), {headers:[0], order:[], columns:[], inferred:false})
  assert.deepEqual(diagramPlan(['Sugar'], []), {headers:[], order:[0], columns:[], inferred:false})
  assert.deepEqual(diagramPlan(['Sugar'], lines('Preheat oven.')).headers, [0])
  assert.deepEqual(diagramPlan(['Mystery product'], lines('Servir.')).inferred, true)
})

test('removing a step and adjusting a quantity preserves the right diagram dependencies', () => {
  const original = [
    {text: 'Preheat oven.', inputSteps: []},
    {text: 'Melt.', ingredientIndexes: [0], inputSteps: []},
    {text: 'Mix.', ingredientIndexes: [1], inputSteps: [1]},
    {text: 'Bake.', inputSteps: [2]}
  ]
  const fields = original.map((step, index) => ({value:step.text, original:step, index}))
  const {positions} = editableLines(['1 tbsp butter','2 eggs'],'en').read('Eggs — 2\nButter — 2 tbsp')
  fields.shift()
  const updated = editedSteps(fields, positions)
  assert.deepEqual(updated, [
    {text:'Melt.', ingredientIndexes:[1], inputSteps:[]},
    {text:'Mix.', ingredientIndexes:[0], inputSteps:[0]},
    {text:'Bake.', inputSteps:[1]}
  ])
  fields[1].value = 'Mix again.'
  assert.deepEqual(editedSteps(fields, positions).slice(1), [{text:'Mix again.'}, {text:'Bake.'}])
})
