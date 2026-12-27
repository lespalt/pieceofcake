// Checks cooking measure and temperature conversions across languages and unit preferences.
import test from 'node:test'
import assert from 'node:assert/strict'
import { convertUnits } from '../frontend/units.js'

const metric = text => convertUnits(text, 'metric')
const cups = text => convertUnits(text, 'cups')

test('original text can be restored without accumulating rounding errors', () => {
  const raw = '  Add 1 lb of butter and 100 g flour.\nBake at 350°F. '
  assert.equal(metric(raw), '  Add 454 g of butter and 100 g flour.\nBake at 177°C. ')
  assert.equal(cups(raw), '  Add 1 lb of butter and 3.53 oz flour.\nBake at 350°F. ')
  assert.equal(convertUnits(raw, 'original'), raw)
  assert.equal(convertUnits(raw, undefined), raw)
})

test('uses Canadian volumes, including fractions and ranges', () => {
  assert.equal(metric('1 cup sugar, 1½ cups flour'), '250 mL sugar, 375 mL flour')
  assert.equal(metric('¾ cup milk'), '187.5 mL milk')
  assert.equal(metric('1 1/2 Tbsp butter, ¼ tsp salt'), '22.5 mL butter, 1.25 mL salt')
  assert.equal(metric('1-1/2 teaspoons'), '7.5 mL')
  assert.equal(metric('½–1 cup and 1 to 2 tbsp'), '125–250 mL and 15–30 mL')
  assert.equal(metric('2 tablespoons and 1 ⁄ 8 tsp'), '30 mL and 0.625 mL')
  assert.equal(metric('.5 cups and 2\u00a0⅓ cups'), '125 mL and 583 mL')
})

test('chooses practical Canadian measures and keeps mass separate', () => {
  assert.equal(cups('250 mL milk, 125ml oil, 500 millilitres water'), '1 cup milk, ½ cup oil, 2 cups water')
  assert.equal(cups('5 ml vanilla, 30 ml syrup, 2.5 mL salt'), '1 tsp vanilla, 2 tbsp syrup, ½ tsp salt')
  assert.equal(cups('375 ml flour + 250 grams sugar'), '1½ cups flour + 8.82 oz sugar')
  assert.equal(cups('1 kg rice'), '35.3 oz rice')
  assert.equal(metric('2 ounces butter, ½ pound flour'), '56.7 g butter, 227 g flour')
  assert.equal(metric('1/2 lb–1 lb'), '227 g–454 g')
})

test('supports German cooking measurements and decimal commas', () => {
  assert.equal(cups('0,5 Liter Milch, 1 EL Öl und 2 TL Salz'), '2 cups Milch, 1 tbsp Öl und 2 tsp Salz')
  assert.equal(cups('1,5 kg Äpfel und 100 Gramm Mehl'), '52.9 oz Äpfel und 3.53 oz Mehl')
  assert.equal(metric('1,5 Esslöffel, ½ Teelöffel'), '22.5 mL, 2.5 mL')
})

test('temperatures including negative numbers, multiple inline units and plural names', () => {
  assert.equal(metric('Bake at 350 F for 25 minutes.'), 'Bake at 177°C for 25 minutes.')
  assert.equal(cups('Bei 180 bis 200 Grad Celsius backen.'), 'Bei 356–392°F backen.')
  assert.equal(metric('375–400°F or 325 degrees Fahrenheit'), '191–204°C or 163°C')
  assert.equal(cups('Freeze at −18 °C.'), 'Freeze at 0°F.')
  assert.equal(cups('Heat 250ml to 80C.'), 'Heat 1 cup to 176°F.')
})

test('leaves counts, unsupported measures, invalid fractions and unrelated text alone', () => {
  const raw = '1/0 cup, 2 eggs, 1 garlic clove, 2 limes, 3 cupsful, 1 c sugar, 4 fl oz, 1 Tasse, 1,000 mL, 2 gélules, A123g, 6 cups2'
  assert.equal(metric(raw), raw)
  assert.equal(cups(raw), raw)
})

test('Canadian French labels preserve original quantities and use one connector', () => {
  const label = line => convertUnits(line, 'original', 'ca')
  assert.equal(label('1 cup lait'), '1 tasse de lait')
  assert.equal(label('2 cups of farine'), '2 tasses de farine')
  assert.equal(label('2 tbsp sucre'), '2 c. à soupe de sucre')
  assert.equal(label('1 1/2 tsp sel'), '1 1/2 c. à thé de sel')
  assert.equal(label('1 EL huile'), '1 c. à soupe d’huile')
  assert.equal(label('½ tasse de lait'), '½ tasse de lait')
  assert.equal(label("1 tasse d'eau"), '1 tasse d’eau')
  assert.equal(label('2 œufs'), '2 œufs')
  assert.equal(label('1 tasse de œufs'), '1 tasse d’œufs')
  assert.equal(label('200 g d’farine'), '200 g de farine')
})

test('French measurements support cup, spoon, weight and temperature conversions', () => {
  const ca = (line, system) => convertUnits(line, system, 'ca')
  assert.equal(ca('250 mL de lait', 'cups'), '1 tasse de lait')
  assert.equal(ca('30 ml sucre', 'cups'), '2 c. à soupe de sucre')
  assert.equal(ca('5 ml de vanille', 'cups'), '1 c. à thé de vanille')
  assert.equal(ca('¾ tasse de lait', 'metric'), '187,5 mL de lait')
  assert.equal(ca('2 c. à soupe d’huile', 'metric'), '30 mL d’huile')
  assert.equal(ca('1 cuillère à café de sel', 'metric'), '5 mL de sel')
  assert.equal(ca('1 à 2 cuillères à thé d’ail', 'metric'), '5–10 mL d’ail')
  assert.equal(ca('1 livre de beurre', 'metric'), '454 g de beurre')
  assert.equal(ca('100 grammes de riz', 'cups'), '3,53 oz de riz')
  assert.equal(ca('Réserver 125 mL pour servir.', 'cups'), 'Réserver ½ tasse pour servir.')
  assert.equal(metric('Cuire à 350 degrés Fahrenheit.'), 'Cuire à 177°C.')
})

test('German shopping lines can switch away from French measures without leftover connectors', () => {
  assert.equal(convertUnits('1 tasse de Milch', 'metric', 'de'), '250 mL Milch')
  assert.equal(convertUnits('1 tasse Milch', 'original', 'de'), '1 cup Milch')
  assert.equal(convertUnits('2 c. à soupe d’Öl', 'cups', 'de'), '2 tbsp Öl')
  assert.equal(convertUnits('1 c. à thé Salz', 'metric', 'de'), '5 mL Salz')
  assert.equal(convertUnits('1 EL Öl', 'original', 'de'), '1 EL Öl')
  assert.equal(convertUnits('2 Tassen Mehl', 'metric', 'de'), '2 Tassen Mehl')
})

test('German prose uses native spoon and cup labels and decimal commas', () => {
  const de = (line, system) => convertUnits(line, system, 'de', { prose: true })
  assert.equal(de('1 tbsp Zucker, 2 tsp Salz', 'original'), '1 EL Zucker, 2 TL Salz')
  assert.equal(de('250 mL Milch und 500 mL Wasser', 'cups'), '1 Tasse Milch und 2 Tassen Wasser')
  assert.equal(de('Mit ½ TL Salz würzen.', 'metric'), 'Mit 2,5 mL Salz würzen.')
  assert.equal(de('1 Esslöffel und 2 Teelöffel', 'original'), '1 EL und 2 TL')
})
