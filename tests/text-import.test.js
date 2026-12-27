// Tests recipe parsing from pasted chats, lists, tables and dictation in three languages.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseRecipeText } from '../frontend/text-import.js'

test('pasted batch yields keep their item labels separate from adjacent timing fields', () => {
  for (const [label, expected] of [
    ['**Yield:** 12 cookies | Prep time: 10 min', '12 cookies'],
    ['Yield: 12 (small cookies)', '12 (small cookies)'],
    ['Makes 2 large loaves, Cook time: 25 min', '2 large loaves'],
    ['Rendement : 8 à 10 biscuits • Cuisson : 20 min', '8 à 10 biscuits'],
    ['Donne 6 crêpes', '6 crêpes'],
    ['Ergibt 12 Muffins', '12 Muffins'],
    ['Ergibt: 1,5 Liter – Kochzeit: 15 min', '1,5 Liter'],
    ['Makes 12', 'Makes 12']
  ]) {
    const draft = parseRecipeText('# Test\n' + label + '\nIngredients\n1 egg\nMethod\nMix.')
    assert.equal(draft.facts?.yield, expected, label)
    assert.deepEqual(draft.ingredients, ['1 egg'])
  }
})

test('pasted serving counts and ranges retain both endpoints in all three languages', () => {
  for (const [label, expected] of [
    ['Serves 4', '4'],
    ['Servings: 4–6', '4–6'],
    ['Yield: 4 to 6 servings', '4 to 6 servings'],
    ['Pour 4 à 6 personnes', '4 à 6 personnes'],
    ['Personnes : 2', '2'],
    ['Portions : 2-3', '2-3'],
    ['Für 1 Person', '1 Person'],
    ['Ergibt 4 bis 6 Portionen', '4 bis 6 Portionen'],
    ['Portionen: 4', '4']
  ]) {
    const draft = parseRecipeText('# Test\n' + label + '\nIngredients\n1 egg\nMethod\nMix.')
    assert.equal(draft.facts?.yield, expected, label)
  }
})

test('alternative measurements stay in the same row for the recipe diagram', () => {
  const draft = parseRecipeText('Brownies\nIngredients\n1 shot (4 Tbs; 60 mL) espresso; 2 eggs\nInstructions\nMix.')
  assert.deepEqual(draft.ingredients, ['1 shot (4 Tbs; 60 mL) espresso','2 eggs'])
})

test('pasted recipe preserves the amounts, ingredient notes and original URL', () => {
  const recipe = parseRecipeText('Pancakes\r\n\r\nIngredients:\r\n• 1 1/2 cups flour\r\n- ½ tsp salt\r\n* 1 egg, beaten\r\nDirections:\r\n1. Mix dry ingredients.\r\n2) Fold in egg.\r\nSource: https://example.org/pancakes?batch=2#recipe')
  assert.deepEqual(recipe, {
    name: 'Pancakes', ingredients: ['1 1/2 cups flour', '½ tsp salt', '1 egg, beaten'],
    steps: [{ text: 'Mix dry ingredients.' }, { text: 'Fold in egg.' }],
    source: 'https://example.org/pancakes?batch=2#recipe'
  })
})

test('German headings, decimal commas and step labels', () => {
  const draft = parseRecipeText('Rezeptname: Kuchen\nZutaten\n▪ 1,5 EL Zucker\n▪ 200 g Butter\nZubereitung\nSchritt 1: Rühren.\nSchritt 2: Backen.')
  assert.equal(draft.name, 'Kuchen')
  assert.deepEqual(draft.ingredients, ['1,5 EL Zucker', '200 g Butter'])
  assert.deepEqual(draft.steps, [{ text: 'Rühren.' }, { text: 'Backen.' }])
})

test('French headings, inline quantities and numbered instructions', () => {
  const draft = parseRecipeText('Nom de la recette : Crêpes\nIngrédients : 1 œuf, 2 tasses de lait et ½ tasse de farine\nPréparation : 1. Mélangez. 2. Faites cuire.')
  assert.equal(draft.name, 'Crêpes')
  assert.deepEqual(draft.ingredients, ['1 œuf', '2 tasses de lait', '½ tasse de farine'])
  assert.deepEqual(draft.steps, [{ text: 'Mélangez.' }, { text: 'Faites cuire.' }])
})

test('single-paragraph dictation tolerates omitted colons and preserves later references', () => {
  const draft = parseRecipeText('Berry pie. Ingredients are two cups berries, one cup sugar and 3 eggs. Instructions Step 1: Mix. Step 2: Repeat step 1.')
  assert.equal(draft.name, 'Berry pie')
  assert.deepEqual(draft.ingredients, ['two cups berries', 'one cup sugar', '3 eggs.'])
  assert.deepEqual(draft.steps, [{ text: 'Mix.' }, { text: 'Repeat step 1.' }])
})

test('recognizes a bullet list followed by numbered directions without headings', () => {
  assert.deepEqual(parseRecipeText('Toast\n- 2 slices bread\n- 1 tbsp butter\n1. Toast.\n2. Butter.\nhttps://example.org/toast'), {
    name: 'Toast', ingredients: ['2 slices bread', '1 tbsp butter'],
    steps: [{ text: 'Toast.' }, { text: 'Butter.' }], source: 'https://example.org/toast'
  })
})

test('Markdown headings preserve fractional amounts and ordinary prose numbers', () => {
  const draft = parseRecipeText('# Bread\n## Ingredients\n1 ½ cups water\n## Method\nUse 1.5 cups. Set timer to 1. Let rest.')
  assert.equal(draft.name, 'Bread')
  assert.deepEqual(draft.ingredients, ['1 ½ cups water'])
  assert.deepEqual(draft.steps, [{ text: 'Use 1.5 cups. Set timer to 1. Let rest.' }])
})

test('partial or ambiguous input never invents missing fields', () => {
  const prose = 'Mix the ingredients and serve.\nKeep the rest for tomorrow.'
  assert.deepEqual(parseRecipeText(prose), { name: '', ingredients: [], steps: [{ text: prose }], source: '' })
  assert.deepEqual(parseRecipeText('Instructions: Mix the ingredients.'), {
    name: '', ingredients: [], steps: [{ text: 'Mix the ingredients.' }], source: ''
  })
  assert.deepEqual(parseRecipeText('Ingredients: 1/2 lime'), {
    name: '', ingredients: ['1/2 lime'], steps: [], source: ''
  })
  assert.deepEqual(parseRecipeText('  '), { name: '', ingredients: [], steps: [], source: '' })
})

test('a chat answer keeps the recipe, linked source and measurements without the surrounding conversation', () => {
  const draft = parseRecipeText([
    'Sure! Here’s a simple dinner, as requested.',
    '# 🍋 **Lemon chicken**',
    'A quick weeknight favourite.',
    '**Servings:** 4 | ⏱️ **Prep time:** 10 min | **Cook time:** 25 minutes',
    '---',
    '## 🛒 Ingredients',
    '**For the chicken:**',
    '- [ ] **2** chicken breasts, halved',
    '### For the sauce',
    '* 1 ½ tbsp _lemon juice_',
    '* 1 tbsp (3 tsp; 15 mL) olive oil',
    '## 👩‍🍳 Instructions',
    '1. **Prepare the chicken:**',
    '   Season both sides. Pat dry.',
    '2. **Bake** at **350°F** (175°C) for **20–25 minutes**.',
    '   - Turn halfway through.',
    '3. Serve with the sauce.',
    '---',
    '### 💡 Tips and variations',
    'Use a different herb next time.',
    'Would you like a shopping list?',
    '**Source:** [Original recipe](https://example.org/lemon?amount=4#recipe)'
  ].join('\n'))
  assert.deepEqual(draft, {
    name: 'Lemon chicken',
    facts: { yield: '4', prepMinutes: 10, cookMinutes: 25 },
    ingredients: ['2 chicken breasts, halved', '1 ½ tbsp lemon juice', '1 tbsp (3 tsp; 15 mL) olive oil'],
    steps: [
      { text: 'Prepare the chicken: Season both sides. Pat dry.' },
      { text: 'Bake at 350°F (175°C) for 20–25 minutes. Turn halfway through.' },
      { text: 'Serve with the sauce.' }
    ],
    source: 'https://example.org/lemon?amount=4#recipe'
  })
})

test('French emoji lists preserve egg counts, spelling, times and final cooking details', () => {
  const draft = parseRecipeText([
    'Bien sûr ! Voici la recette.',
    '🥞 **Crêpes au citron**',
    'Pour 4 personnes • Préparation : 15 min • Cuisson : 10 min',
    '🛒 Ingrédients :',
    '✅ 2 œufs',
    '✅ 1,5 tasse de farine',
    '✅ 1 c. à thé de zeste',
    '👩‍🍳 Étapes de préparation',
    '1️⃣ **Mélanger :** Fouetter les œufs avec la farine.',
    '2️⃣ Cuire 2 min de chaque côté.',
    'Si tu veux une pâte plus légère, ajoute de l’eau.',
    'Si tu veux, je peux aussi passer aux mesures métriques.'
  ].join('\n'))
  assert.equal(draft.name, 'Crêpes au citron')
  assert.deepEqual(draft.facts, { yield: '4 personnes', prepMinutes: 15, cookMinutes: 10 })
  assert.deepEqual(draft.ingredients, ['2 œufs', '1,5 tasse de farine', '1 c. à thé de zeste'])
  assert.deepEqual(draft.steps, [
    { text: 'Mélanger : Fouetter les œufs avec la farine.' },
    { text: 'Cuire 2 min de chaque côté. Si tu veux une pâte plus légère, ajoute de l’eau.' }
  ])
})

test('German answers can give the recipe name in a greeting and use recipe subheadings', () => {
  const draft = parseRecipeText([
    'Gerne! Hier ist ein Rezept für **Apfelkuchen**.',
    '## 🍏 Zutaten (für 4 Personen)',
    '**Für den Teig:**',
    '• 200 g Mehl',
    '• 1 Prise Salz',
    '**Für den Belag:**',
    '• 3 Äpfel, geschält',
    '## Zubereitung',
    '**Schritt 1:** Mehl und Salz vermischen.',
    '**Schritt 2 – Backen:**',
    'Mit Äpfeln belegen und bei 180 °C backen.',
    '💡 Tipp: Mit Zimt verfeinern.',
    'Guten Appetit!',
    'Quelle: <https://example.org/kuchen>'
  ].join('\n'))
  assert.equal(draft.name, 'Apfelkuchen')
  assert.equal(draft.facts.yield, '4 Personen')
  assert.deepEqual(draft.ingredients, ['200 g Mehl', '1 Prise Salz', '3 Äpfel, geschält'])
  assert.deepEqual(draft.steps, [
    { text: 'Mehl und Salz vermischen.' },
    { text: 'Backen: Mit Äpfeln belegen und bei 180 °C backen.' }
  ])
  assert.equal(draft.source, 'https://example.org/kuchen')
})

test('Markdown tables support different column orders, separate units, notes and empty quantities', () => {
  for (const [table, expected] of [
    ['| Ingredient | Amount | Notes |\n| :--- | ---: | --- |\n| **Butter** | 100 g | cold, 1 cm cubes |\n| Salt | | to taste |',
      ['100 g Butter, cold, 1 cm cubes', 'Salt, to taste']],
    ['Ingrédients\nQuantité | Unité | Ingrédient\n--- | --- | ---\n1,5 | tasse | lait\n2 | — | œufs',
      ['1,5 tasse lait', '2 œufs']],
    ['| Menge | Zutat |\n| --- | --- |\n| ½ TL | Salz |', ['½ TL Salz']]
  ]) {
    const draft = parseRecipeText('# Test\n' + table + '\n## Method\n1. Mix. 2. Serve.')
    assert.equal(draft.name, 'Test')
    assert.deepEqual(draft.ingredients, expected)
    assert.deepEqual(draft.steps, [{ text: 'Mix.' }, { text: 'Serve.' }])
  }
})

test('a formatted list can imply the sections and emphasized steps can include details on subsequent lines', () => {
  const draft = parseRecipeText([
    'Here you go!', '```markdown', '## **Toast**', '- **2 slices** bread', '- butter',
    '### Step 1: Toast the bread', 'Use setting 2.',
    '### Step 2: Spread butter', 'Serve warm.', '```',
    'Would you like to try a sweeter version?'
  ].join('\n'))
  assert.equal(draft.name, 'Toast')
  assert.deepEqual(draft.ingredients, ['2 slices bread', 'butter'])
  assert.deepEqual(draft.steps, [
    { text: 'Toast the bread: Use setting 2.' },
    { text: 'Spread butter: Serve warm.' }
  ])
})

test('unstructured notes keep their Markdown, chatty wording and punctuation', () => {
  const text = 'Here is my idea:\n**Toast** 🥖\nDo you want butter?\nTip: try jam.'
  assert.deepEqual(parseRecipeText(text), { name: '', ingredients: [], steps: [{ text }], source: '' })
})

test('a tip between instructions and an inline source leave all cooking details intact', () => {
  const draft = parseRecipeText([
    'Recipe title: Bread',
    'Ingredients', '**Dry ingredients**', '1) 2 cups flour', '2) salt',
    '**Wet ingredients**', '3) 1 cup water',
    'Method',
    '1. **Mix**', 'Add the water gradually.',
    'Tip: A spatula is handy.',
    '2. Bake at 200°C. Source: https://example.org/bread',
    'I can also offer alternatives.'
  ].join('\n'))
  assert.equal(draft.name, 'Bread')
  assert.deepEqual(draft.ingredients, ['2 cups flour', 'salt', '1 cup water'])
  assert.deepEqual(draft.steps, [{ text: 'Mix: Add the water gradually.' }, { text: 'Bake at 200°C.' }])
  assert.equal(draft.source, 'https://example.org/bread')
})
