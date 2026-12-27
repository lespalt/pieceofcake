// Tests concise cooking diagram labels in English, French and German.
import test from 'node:test'
import assert from 'node:assert/strict'
import { stepLabel } from '../frontend/step-label.js'

function check(text, action, detail = '') {
  assert.deepEqual(stepLabel(text), { action, detail })
}

test('English diagram labels use short cooking actions and stated measurements', () => {
  check('Over low heat, melt the butter.', 'Melt')
  check('Melt the butter and chocolate.', 'Melt')
  check('In a large bowl, mix all dry ingredients.', 'Mix')
  check('Gently fold in the egg whites.', 'Fold in')
  check('Bake at 350°F for 30 to 40 minutes.', 'Bake', '350°F · 30–40 min')
  check('Bake at 350°F (170°C) for 30 to 40 min.', 'Bake', '350°F (170°C) · 30–40 min')
  check('Air-fry salmon 8–10 minutes at 400 degrees Fahrenheit.', 'Air-fry', '400°F · 8–10 min')
})

test('French instructions retain the original form of the verb', () => {
  check('Faire fondre le chocolat.', 'Faire fondre')
  check('Dans un bol, mélangez les ingrédients pendant 45 secondes.', 'Mélangez', '45 s')
  check('Cuire au four à 180 °C de 15 à 20 minutes.', 'Cuire au four', '180°C · 15–20 min')
  check('Laisser reposer pendant 1 heure 30 minutes.', 'Laisser reposer', '1 h 30 min')
})

test('German salmon directions find verbs late in a sentence and preserve unknown scales', () => {
  check('Falls der Lachs Haut hat, diese entfernen. Den Lachs mit Küchenpapier trocken tupfen, sodass die Oberfläche größtenteils trocken ist. In 1 bis 2 inches große Würfel schneiden.', 'Würfel schneiden')
  check('Die Gewürze in einer kleinen Schüssel vermischen.', 'Vermischen')
  check('Lachswürfel mit Gewürzmischung und Öl vermengen; dafür kann man die Hände verwenden.', 'Vermengen')
  check('Die Lachsstücke in den Airfryer geben und etwas verteilen, damit sie nicht übereinanderliegen. Bei 400 degrees 8 Minuten garen.', 'Garen', '400° · 8 min')
  check('Der Lachs sollte außen goldbraun und fest, innen saftig sein. Mit einer Gabel prüfen: Die Stücke sollten leicht auseinanderflocken. Für einen mittleren Gargrad 6-7 Minuten garen.', 'Prüfen')
  check('The salmon should be golden brown. Check with a fork. Cook 6-7 minutes for medium.', 'Check')
  check('Brown the butter.', 'Brown')
  check('Den Teig bei 180 Grad Celsius 20 bis 25 Minuten backen.', 'Backen', '180°C · 20–25 min')
})

test('labels keep units and avoid invented temperatures and timings', () => {
  check('Bake until golden brown.', 'Bake')
  check('Mix in 1 c sugar and bake at 350F.', 'Mix in', '350°F')
  check('Freeze at −18 °C for 1½ hours.', 'Freeze', '−18°C · 1½ h')
  check('Refrigerate for 1/2 hour.', 'Refrigerate', '1/2 h')
  check('Gently brush with 10 mL oil.', 'Brush')
  check('rest for 5 mins.', 'Rest', '5 min')
})

test('unfamiliar wording stays compact and blank input stays blank', () => {
  check('gather the utensils and a wide pan.', 'Gather the utensils')
  check('', '')
})
