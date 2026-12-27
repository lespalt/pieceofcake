// Checks recipe text and cover extraction from structured metadata and page content.
import test from 'node:test'
import assert from 'node:assert/strict'
import { recipeImageURLs, recipePageText } from '../backend/node/recipe-page.js'

const ld = data => '<script type="application/ld+json">' + JSON.stringify(data) + '</script>'

const recipeLink = 'https://example.org/recipes/cake'

test('accepts direct image URLs and ImageObject IDs without fetching unrelated graph nodes', () => {
  for (const image of [
    '/hero.jpg',
    { '@type': 'ImageObject', '@id': '/hero.jpg' },
    { '@type': 'ImageObject', '@id': '/hero.jpg', url: '/hero.jpg' },
  ]) {
    const page = ld({ '@type': 'Recipe', image })
    assert.deepEqual(recipeImageURLs(page, recipeLink), ['https://example.org/hero.jpg'])
  }
  const page = ld({ '@type': 'Recipe', image: { '@id': 'https://example.org/recipe#image' } })
  assert.deepEqual(recipeImageURLs(page, recipeLink), [])
})

test('recipe covers resolve JSON-LD image arrays and local references before social previews', () => {
  const html = ld({ '@graph': [
    { '@type': 'WebSite', image: '/website.jpg' },
    { '@type': 'Recipe', image: '/related.jpg' },
    { '@type': 'Recipe', name: 'Cake', recipeIngredient: ['milk'], recipeInstructions: 'Mix.',
      image: [{ '@id': '#main' }, '../cake.jpg#small', { '@type': 'ImageObject', url: './second.jpg' }, '#third'] },
    { '@id': '#main', '@type': 'ImageObject', contentUrl: '/cake.jpg' },
    { '@id': '#third', '@type': 'ImageObject', url: '//cdn.example.org/cake.jpg' },
  ] }) + '<meta name="twitter:image" content="social.png">' +
    '<meta property="og:image" content="/cake.jpg">' +
    '<meta property="og:image:secure_url" content="preview.jpg?w=800&amp;q=90">'
  assert.deepEqual(recipeImageURLs(html, recipeLink), [
    'https://example.org/cake.jpg', 'https://example.org/recipes/second.jpg',
    'https://cdn.example.org/cake.jpg', 'https://example.org/recipes/preview.jpg?w=800&q=90',
    'https://example.org/recipes/social.png',
  ])
})

test('uses recipe-specific markup and exact title matches, ignoring logos, tiny images and unrelated photos', () => {
  const html = '<h1>Bean Soup</h1><img src="logo.png"><img src="other.jpg">' +
    '<section class="recipe-card"><div itemprop="image"><img data-src="/dish.jpg" src="placeholder.gif"></div></section>' +
    '<div class="wprm-recipe-image"><img data-lazy-src="hero.webp"></div>' +
    '<img class="featured-image" src="/logo.svg"><img class="title-image" width="1" src="/stats.gif">' +
    '<img alt="bean soup" src="/dinner.avif"><aside class="related-recipes"><img class="recipe-image" src="/soup.jpg"></aside>'
  assert.deepEqual(recipeImageURLs(html, recipeLink), [
    'https://example.org/dish.jpg', 'https://example.org/recipes/hero.webp', 'https://example.org/dinner.avif',
  ])
})

test('skips unsafe URLs, unrecognized sources, unresolved fragments and circular image references', () => {
  const html = ld([
    { '@type': 'Recipe', image: ['#one', '#missing', 'data:image/png;base64,abc', 'javascript:alert(1)',
      'file:///local.jpg', 'https://user@example.org/path', '//example.org:8080/photo.jpg', '/avatar.png'] },
    { '@id': '#one', contentUrl: '#two' }, { '@id': '#two', url: '#one' },
  ]) + '<meta property="og:image" content="/image.svg"><img src="/unrelated.jpg">'
  for (const page of [html, '', null, '<script type="application/ld+json">broken</script>']) {
    assert.deepEqual(recipeImageURLs(page, recipeLink), [])
  }
})

test('prefers the complete JSON-LD recipe and keeps its sections, amounts and timing', () => {
  const page = ld({ '@graph': [
    { '@type': 'WebSite', name: 'Site name' },
    { '@type': 'Recipe', name: 'Unrelated link' },
    {
      '@type': ['Thing', 'https://schema.org/Recipe'], name: 'Beans &amp; rice',
      description: 'Introduction'.repeat(500), review: { text: 'My review' },
      recipeYield: ['4', '4 portions'], prepTime: 'PT10M', cookTime: 'PT30M', totalTime: 'PT40M',
      recipeIngredient: [
        { name: 'For the base', itemListElement: ['1 ½ cups rice', '3&nbsp;cups water'] },
        { name: 'beans', requiredQuantity: { value: 250, unitText: 'g' } },
      ],
      recipeInstructions: [{ '@type': 'HowToSection', name: 'Cook the rice', itemListElement: [
        { '@type': 'HowToStep', text: '<p>Boil for <b>20 minutes</b>.</p>', url: 'https://example.test/boil' },
        { '@type': 'ListItem', item: { '@id': '#drain' } },
      ] }, 'Stir in the beans.'],
    },
    { '@id': '#drain', '@type': 'HowToStep', name: 'Drain.' },
  ] }) + '<h1>Different recipe</h1><p>Ingredients: pepper</p><p>Instructions: stir</p>'
  const source = recipePageText(page)
  assert.match(source, /^Beans & rice\nrecipeYield 4 \/ 4 portions\nprepTime PT10M\ncookTime PT30M\ntotalTime PT40M/)
  assert.match(source, /Ingredients\nFor the base\n1 ½ cups rice\n3 cups water\n250 g beans/)
  assert.match(source, /Instructions\nCook the rice\nBoil for 20 minutes\.\nDrain\.\nStir in the beans\./)
  assert.doesNotMatch(source, /Site name|Introduction|Unrelated|review|example.test|pepper/)
})

test('broken JSON, unrelated scripts and cycles are ignored, including external references', () => {
  const page = '<script type="application/ld+json">{bad}</script>' + ld([
    { '@id': '#loop', name: 'Dough', itemListElement: [{ '@id': '#loop' }] },
    { '@type': 'WebPage', mainEntity: {
      '@type': 'Recipe', name: 'Bread', ingredients: ['400 g flour'],
      recipeInstructions: [{ '@id': '#loop' }, { '@id': 'https://example.test' }, { text: 'Knead.' }],
    } },
  ])
  assert.equal(recipePageText(page), 'Bread\nIngredients\n400 g flour\nInstructions\nDough\nKnead.')
})

test('microdata uses meta content, machine-readable times, and nested step markup', () => {
  const source = recipePageText('<section itemscope itemtype="https://schema.org/Recipe">' +
    '<meta itemprop="name" content="Crêpes"><time itemprop="prepTime" datetime="PT5M">5 minutes</time>' +
    '<span itemprop="recipeYield">2 personnes</span><meta itemprop="recipeIngredient" content="1 œuf">' +
    '<span itemprop="recipeIngredient"><span>200</span><span>mL</span> de lait</span>' +
    '<ol itemprop="recipeInstructions"><li itemprop="recipeInstructions">Mélanger.</li><li>Cuire.</li></ol>' +
    '<section itemprop="review">Avoid this.</section></section>')
  assert.equal(source, 'Crêpes\nrecipeYield 2 personnes\nprepTime PT5M\nIngredients\n1 œuf\n200 mL de lait\nInstructions\nMélanger.\nCuire.')
})

test('a focused card wins over surrounding blog content and related recipes', () => {
  const source = recipePageText('<nav>Menu</nav><article><h1>Soup story</h1>' +
    '<p>Ingredients: lots of distracting text</p><section class="recipe-card"><h2>Bean soup</h2>' +
    '<ul><li>1 can of beans</li><li>2 cups stock</li></ul>' +
    '<ol><li>Simmer.</li><li>Serve.</li></ol></section><aside class="related-recipes">See more</aside></article>')
  assert.equal(source, 'Bean soup\nIngredients\n1 can of beans\n2 cups stock\nInstructions\nSimmer.\nServe.')
})

test('DE and FR headings keep ingredient rows while discarding hidden data and navigation', () => {
  for (const [a, b, stop] of [['Zutaten', 'Zubereitung', 'Kommentare'], ['Ingrédients', 'Préparation', 'Avis']]) {
    const source = recipePageText('<title>Pizza</title><main><p>Introduction</p><h2>' + a + '</h2>' +
      '<table><tr><td>1,5</td><td>kg</td><td>Mozzarella</td></tr></table><h2>' + b + '</h2>' +
      '<script>throw 1</script><nav>Menu</nav><div hidden>Secret</div><div class="ad-slot">Buy now</div>' +
      '<p>200 °C, 15 min.</p><h3>' + stop + '</h3><p>Discussion</p></main>')
    assert.equal(source, 'Pizza\nIngredients\n1,5 kg Mozzarella\nInstructions\n200 °C, 15 min.')
  }
})

test('plain class-based ingredients and instructions without headings', () => {
  const html = '<article><h1>Rice</h1><div class="ingredients"><p>100 g rice</p></div>' +
    '<div class="instructions"><p>Cook and eat.</p></div></article>'
  assert.equal(recipePageText(html), 'Rice\nIngredients\n100 g rice\nInstructions\nCook and eat.')
})

test('partial schema can be completed using visible instructions', () => {
  const source = recipePageText(ld({ '@type': 'Recipe', name: 'Tea', recipeIngredient: ['1 bag tea'] }) +
    '<article><h2>Instructions</h2><p>Steep for 5 minutes.</p></article>')
  assert.equal(source, 'Tea\nIngredients\n1 bag tea\nInstructions\nSteep for 5 minutes.')
})

test('overlong recipe text is bounded and keeps both lists', () => {
  const source = recipePageText(ld({ '@type': 'Recipe', name: 'Bread', recipeIngredient: ['100 g flour'.repeat(3000)],
    recipeInstructions: 'Bake at 180 °C for 40 minutes. '.repeat(1000) }))
  assert.ok(source.length <= 16_000)
  assert.ok(source.includes('100 g flour'))
  assert.ok(source.includes('Bake at 180 °C for 40 minutes.'))
})

test('non-recipes, blank pages, scripts and metadata alone are unusable', () => {
  for (const input of ['', ' ', null, '<title>Cookies</title><p>Log in to continue.</p>',
    '<script type="application/ld+json">{oops</script>', '<nav>Ingredients</nav><footer>Steps</footer>',
    ld({ '@type': 'Recipe', name: 'Bread', image: 'https://example.test/bread.jpg' }),
  ]) assert.equal(recipePageText(input), '')
})

test('keeps unstructured cooking prose for inference in all three languages', () => {
  for (const paragraph of [
    'Mix 150 g flour with 2 eggs and 250 ml milk. Fry until golden.',
    'Mélanger 150 g de farine, 2 œufs et 250 ml de lait. Cuire à la poêle.',
    '150 g Mehl mit 2 Eiern und 250 ml Milch verrühren. In der Pfanne braten.'
  ]) {
    const html = '<title>Crêpes</title><article><p>' + paragraph + '</p><h3>Reviews</h3><p>Comment</p></article>'
    assert.equal(recipePageText(html), 'Crêpes\n' + paragraph)
  }
})
