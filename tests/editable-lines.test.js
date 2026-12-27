// Checks that editing localized recipe lines preserves source text and updates step references.
import test from 'node:test'
import assert from 'node:assert/strict'
import { editableLines } from '../frontend/recipe-editor.js'

test('saving a localized editor preserves source languages, fractions and exact decimal amounts', () => {
  const source = [
    '1 lb. Lachs (siehe Hinweis 1)',
    '1/3 cup of milk',
    '2,54321 kg de farine',
    '1/4 tsp. (1.5 g) table salt',
    '0.333333 L Milch',
    '1½ c. à thé d’huile d’olive',
  ]
  const editor = editableLines(source, 'fr')
  assert.equal(editor.text, [
    'Saumon (voir note 1) — 1 lb',
    'Lait — 1/3 tasse',
    'Farine — 2,54321 kg',
    'Sel de table — 1/4 c. à thé (1,5 g)',
    'Lait — 0,333333 L',
    'Huile d’olive — 1½ c. à thé',
  ].join('\n'))
  let saved = editor.read(editor.text)
  assert.deepEqual(saved.positions, new Map(source.map((_, i) => [i, i])))
  for (const language of ['en', 'de', 'fr']) {
    const reopened = editableLines(saved.ingredients, language)
    saved = reopened.read(reopened.text)
    assert.deepEqual(saved.ingredients, source)
  }
})

test('reordering, inserting and removing lines remaps original step references to the new indexes', () => {
  const editor = editableLines(['1 tbsp sugar', '2 eggs', '1 cup of milk', 'salt'], 'de')
  const [sugar, , milk, salt] = editor.text.split('\n')
  const edited = ['  ' + milk, '', 'Butter — 115 g', salt, '   ', sugar + '  '].join('\r\n')
  assert.deepEqual(editor.read(edited), {
    ingredients: ['1 cup of milk', '115 g Butter', 'salt', '1 tbsp sugar'],
    positions: new Map([[2, 0], [3, 2], [0, 3]]),
  })
})

test('an edited quantity replaces only its line and leaves the other source text intact', () => {
  const editor = editableLines(['1 tbsp butter', '1 c. à thé de sucre'], 'de')
  const edited = editor.text.replace('1 EL', '2 EL')
  assert.deepEqual(editor.read(edited), {
    ingredients: ['2 EL Butter', '1 c. à thé de sucre'],
    positions: new Map([[0, 0], [1, 1]]),
  })
  assert.deepEqual(editor.read(editor.text).ingredients, ['1 tbsp butter', '1 c. à thé de sucre'])
})

test('identical localized labels consume each source occurrence only once', () => {
  const editor = editableLines(['1 tbsp butter', '1 EL Butter'], 'fr')
  const label = 'Beurre — 1 c. à soupe'
  assert.equal(editor.text, label + '\n' + label)
  assert.deepEqual(editor.read([label, 'Sel', label, label].join('\n')), {
    ingredients: ['1 tbsp butter', 'Sel', '1 EL Butter', '1 c. à soupe Beurre'],
    positions: new Map([[0, 0], [1, 2]]),
  })
})

test('new recipes accept both line orders, and clearing all lines removes all mappings', () => {
  const editor = editableLines([], 'en')
  assert.equal(editor.text, '')
  assert.deepEqual(editor.read('Sugar — 1 cup (200 g)\n2 eggs\n\nSalt to taste'), {
    ingredients: ['1 cup (200 g) Sugar', '2 eggs', 'Salt to taste'],
    positions: new Map(),
  })
  assert.deepEqual(editableLines(['Sugar', '2 eggs'], 'en').read(' \n\t\n'), {
    ingredients: [], positions: new Map(),
  })
})
