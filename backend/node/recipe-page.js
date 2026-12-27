// Extracts recipe text and candidate cover URLs from HTML for the local import service.
import { parse, parseFragment } from 'parse5'

const limit = 16_000
const skip = /^(script|style|noscript|template|iframe|svg|canvas|video|audio|object|nav|menu|footer|button|input|select|textarea)$/
const noise = /(^|[\s_-])(ads?|advertisements?|newsletter|cookie|social|share|related|reviews?|comments?|ratings?|sidebar|menu|navigation|breadcrumb|werbung|kommentare|commentaires)(?=$|[\s_-])/i
const block = /^(br|p|div|ul|ol|li|h[1-6]|section|article|tr|dt|dd|hr)$/

// Keep a bounded tree of visible text and elements. Collect JSON-LD separately.
function readable(root, scripts = []) {
  let remaining = 60_000
  function children(parent, depth) {
    const result = []
    if (depth > 80) return result
    for (const child of parent.childNodes ?? []) {
      if (--remaining < 0) break
      if (child.nodeName === '#text') {
        result.push(child.value)
        continue
      }
      const tag = child.tagName
      if (!tag) continue
      const attrs = Object.fromEntries(child.attrs.map(({ name, value }) => [name, value]))
      if (tag === 'script' && /ld\+json/i.test(attrs.type) && scripts.length < 80) {
        scripts.push(child.childNodes[0]?.value)
      }
      if (skip.test(tag) || attrs.hidden !== undefined || attrs['aria-hidden'] === 'true' ||
          /^(navigation|dialog)$/.test(attrs.role) || /^(review|aggregateRating)$/.test(attrs.itemprop) ||
          noise.test(attrs.id) || noise.test(attrs.class) || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style)) continue
      result.push({ tag, attrs, children: children(child, depth + 1) })
    }
    return result
  }
  return { children: children(root, 0) }
}

// Stop at the first matching ancestor to avoid repeated child steps.
function select(root, matches, max = 256) {
  const found = []
  function visit(parent) {
    for (const child of parent.children) {
      if (found.length === max) break
      if (typeof child === 'string') continue
      if (matches(child)) found.push(child)
      else visit(child)
    }
  }
  visit(root)
  return found
}

const first = (root, matches) => select(root, matches, 1)[0]

// Keep list items and table rows separate, but join inline amounts and units.
function text(node) {
  if (!node) return ''
  const parts = []
  function read(current) {
    if (typeof current === 'string') {
      parts.push(current.replace(/\s+/g, ' '))
      return
    }
    const boundary = block.test(current.tag) ? '\n' : ' '
    parts.push(boundary)
    for (const child of current.children) read(child)
    parts.push(boundary)
  }
  read(node)
  return parts.join('').split('\n').map(line => line.replace(/\s+/g, ' ').replace(/ +([,.;!?])/g, '$1').trim())
    .filter(Boolean).join('\n')
}

function clean(value) {
  if (typeof value === 'number') return String(value)
  if (typeof value !== 'string') return ''
  const raw = value.slice(0, limit)
  if (!/<[a-z!]|&(?:#|[a-z]\w{1,31};)/i.test(raw)) return raw.replace(/[^\S\n]+/g, ' ').trim()
  return text(readable(parseFragment(raw)))
}

function format({ name, details, ingredients, steps }) {
  const header = [name.slice(0, 250), details.slice(0, 600)].filter(Boolean)
  // Leave room for both lists even on unusually large pages.
  const amount = Math.max(5500, limit - 900 - steps.length)
  if (ingredients) header.push('Ingredients\n' + ingredients.slice(0, amount))
  if (steps) header.push('Instructions\n' + steps)
  return header.join('\n').slice(0, limit).trim()
}

// Only follow local JSON-LD references. Never dereference a URL or run a script.
function schemaIndex(scripts) {
  const recipes = []
  const ids = new Map()
  for (const script of scripts) {
    let data
    try { data = JSON.parse(script) } catch { continue }
    const queue = [data]
    for (let i = 0; i < queue.length && i < 10_000; i++) {
      const item = queue[i]
      if (!item || typeof item !== 'object') continue
      const id = item['@id']
      if (id && Object.keys(item).length > 1) ids.set(id, item)
      const types = [item['@type']].flat()
      if (types.some(type => typeof type === 'string' && /(?:^|[/:#])Recipe$/i.test(type))) {
        recipes.push(item)
      }
      for (const nested of Object.values(item)) {
        if (nested && typeof nested === 'object') queue.push(nested)
      }
    }
  }
  return { recipes, ids }
}

function structured(scripts) {
  const { recipes, ids } = schemaIndex(scripts)
  function lines(field) {
    const result = []
    const seen = new Set()
    let left = limit
    function append(line) {
      if (line) result.push(line)
      left -= line.length + 1
    }
    function add(value, depth = 0) {
      if (value == null || depth > 20 || left <= 0) return
      if (typeof value !== 'object') {
        append(clean(value))
        return
      }
      const item = ids.get(value['@id']) ?? value
      if (seen.has(item)) return
      seen.add(item)
      if (Array.isArray(item)) {
        for (const child of item) {
          if (left <= 0) break
          add(child, depth + 1)
        }
        return
      }
      const children = item.itemListElement ?? item.steps ?? item.item
      const name = clean(item.name)
      const body = clean(item.text ?? item['@value'] ?? item.description)
      const quantity = item.requiredQuantity ?? item
      const amount = typeof quantity === 'object'
        ? [clean(quantity.value), clean(quantity.unitText ?? quantity.unitCode)].filter(Boolean).join(' ')
        : clean(quantity)
      if (amount || (name && !body.startsWith(name))) append([amount, name].filter(Boolean).join(' '))
      if (body) append(body)
      add(children, depth + 1)
    }
    add(field)
    return result.join('\n')
  }

  let partial
  for (const recipe of recipes.slice(0, 16)) {
    const ingredients = lines(recipe.recipeIngredient ?? recipe.ingredients)
    const steps = lines(recipe.recipeInstructions ?? recipe.instructions)
    if (!ingredients && !steps) continue
    const details = ['recipeYield', 'prepTime', 'cookTime', 'totalTime'].map(key => {
      const value = lines(recipe[key])
      return value && key + ' ' + value.replaceAll('\n', ' / ')
    }).filter(Boolean).join('\n')
    const result = { name: clean(recipe.name ?? recipe.headline), details, ingredients, steps }
    if (ingredients && steps) return result
    partial ??= result
  }
  return partial
}

const ingredientsHeading = /^(?:(?:les |recipe )?ingr[eé]dients?|zutaten(?:liste)?|what you(?:’|')ll need)\b/iu
const stepsHeading = /^(?:instructions?|directions?|method|steps?|pr[ée]paration|[ée]tapes?|mode de pr[ée]paration|zubereitung|anleitung|zubereitungsschritte|how to (?:make|prepare))\b/iu
const stopHeading = /^(?:reviews?|comments?|commentaires?|avis|kommentare|bewertungen|related recipes|you may also like|weitere rezepte|recettes similaires|nutrition(?:al)?(?: facts| information)?|valeurs nutritives|nährwerte|leave a (?:comment|reply))\b/iu

function isCard({ attrs }) {
  return attrs.id === 'recipe' || attrs.itemtype?.includes('/Recipe') ||
    /(^|\s)(wprm-recipe|tasty-recipes|recipe-card|recipe)(\s|$)/.test(attrs.class)
}
const quantityStart = /^[\d¼½¾⅓⅔⅛⅜⅝⅞]/

const notPhoto = /(?:^|[\s_./-])(?:logos?|icons?|favicon|avatar|author|placeholder|spacer|pixel|tracking|badge|banner|sprite|advert|gravatar)(?:$|[\s_./-])/i
const cover = /(?:^|[\s_-])(?:(?:recipe|title|featured|hero|cover|post)[_-](?:photo|image)|post-thumbnail)(?=$|[\s_-])/i

// Use only the selected recipe or page-level cover metadata. Never pick an
// arbitrary first <img>, which is frequently the publisher's logo or an ad.
export function recipeImageURLs(html, finalURL) {
  if (typeof html !== 'string' || !html.trim()) return []
  const scripts = []
  const page = readable(parse(html), scripts)
  const { recipes, ids } = schemaIndex(scripts)
  const recipe = recipes.find(r => (r.recipeIngredient || r.ingredients) && (r.recipeInstructions || r.instructions))
    ?? recipes.find(r => r.recipeIngredient || r.recipeInstructions) ?? recipes[0]
  const urls = new Set()
  function add(value) {
    if (urls.size >= 12 || typeof value !== 'string' || value.length > 8192) return
    const raw = value.trim()
    if (!raw || /^[#?]/.test(raw) || /[\x00-\x1f\\]/.test(raw)) return
    const url = URL.parse(raw, finalURL)
    if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
        notPhoto.test(url.pathname) || /\.(?:svgz?|ico|html?|pdf|mp4)$/i.test(url.pathname)) return
    url.hash = ''
    if (url.href !== finalURL) urls.add(url.href)
  }

  const seen = new Set()
  function image(value, depth = 0) {
    if (!value || depth > 12 || seen.size > 200 || seen.has(value)) return
    seen.add(value)
    if (typeof value === 'string') {
      const definition = ids.get(value)
      if (definition && definition.contentUrl !== value && definition.url !== value) image(definition, depth + 1)
      else add(value)
    } else if (Array.isArray(value)) {
      for (const part of value.slice(0, 40)) image(part, depth + 1)
    } else if (typeof value === 'object') {
      image(value.contentUrl, depth + 1)
      image(value.url, depth + 1)
      const id = value['@id']
      if (id && ids.has(id) && ids.get(id) !== value) image(ids.get(id), depth + 1)
      else if (!value.url && !value.contentUrl && typeof id === 'string' &&
          /\.(?:jpe?g|png|gif|webp|avif)(?:[?#]|$)/i.test(id)) add(id)
    }
  }
  image(recipe?.image)

  const metadata = select(page, node => node.tag === 'meta')
  for (const tag of [/^og:image(?::(?:secure_url|url))?$/i, /^twitter:image(?::src)?$/i]) {
    for (const { attrs } of metadata) if (tag.test(attrs.property || attrs.name)) add(attrs.content)
  }

  const title = (clean(recipe?.name) || text(first(page, node => node.tag === 'h1'))).toLowerCase()
  const card = first(page, isCard)
  function addPhoto(node) {
    const { attrs } = node
    if ([attrs.alt, attrs.class, attrs.id].some(value => notPhoto.test(value))) return
    if (+attrs.width < 100 || +attrs.height < 100) return
    add(attrs.content || attrs.href || attrs['data-lazy-src'] || attrs['data-src'] || attrs.src)
  }
  if (card) {
    for (const photo of select(card, n => n.attrs.itemprop === 'image')) {
      addPhoto(photo)
      const nested = first(photo, n => n.tag === 'img' || n.attrs.itemprop === 'contentUrl')
      if (nested) addPhoto(nested)
    }
  }
  const marked = select(page, ({ tag, attrs }) => cover.test(attrs.class) || cover.test(attrs.id) ||
    (tag === 'img' && title && (attrs.alt || attrs.title)?.trim().toLowerCase() === title))
  for (const node of marked) {
    const photo = node.tag === 'img' ? node : first(node, n => n.tag === 'img')
    if (photo) addPhoto(photo)
  }
  return [...urls]
}

function visible(root) {
  const read = node => node.attrs.content || node.attrs.datetime || text(node)
  function collect(matches) {
    return select(root, matches).map(read).filter(Boolean).join('\n')
  }
  const property = key => collect(node => node.attrs.itemprop?.split(/\s+/).includes(key))
  const heading = text(first(root, node => node.tag === 'h1' || /recipe-title|wprm-recipe-name|tasty-recipes-title/.test(node.attrs.class)))
    || text(first(root, node => /^h[23]$/.test(node.tag)))
  const name = (ingredientsHeading.test(heading) || stepsHeading.test(heading) ? '' : heading)
    || property('name').split('\n')[0]
  const ingredients = property('recipeIngredient') || property('ingredients')
  const steps = property('recipeInstructions')
  const details = ['recipeYield', 'prepTime', 'cookTime', 'totalTime'].map(key => {
    const value = property(key)
    return value && key + ' ' + value
  }).filter(Boolean).join('\n')
  if (ingredients && steps) return { name, ingredients, steps, details }

  const lines = text(root).split('\n')
  const start = lines.findIndex(line => ingredientsHeading.test(line))
  const method = lines.findIndex((line, i) => i > start && stepsHeading.test(line))
  const stop = lines.findIndex((line, i) => i > Math.max(start, method) && stopHeading.test(line))
  const end = stop < 0 ? lines.length : stop
  // Some cooks put everything in a paragraph, with no recipe card or headings.
  // Give inference the original prose rather than guessing where to split it.
  let prose = ''
  if ((!ingredients || !steps) && (start < 0 || method < 0)) {
    const body = lines.slice(0, end).join('\n').slice(0, limit)
    const measured = /[\d¼½¾⅓⅔]\s*(?:g|kg|ml|l|oz|lb|cups?|tbsp|tsp|tasses?|c\. à|el|tl|grammes?|gramm)\b/i
    const cooking = /\b(?:mix|bake|cook|whisk|stir|simmer|boil|heat|roast|fold|fry|mélange[rz]|cuire|ajoute[rz]|fouette[rz]|chauffe[rz]|mischen|backen|kochen|rühren|verrühren|braten|erhitzen)\b/i
    if (measured.test(body) && cooking.test(body)) prose = body
  }
  const content = (index, until) => {
    if (index < 0) return ''
    const first = lines[index].split(/[:：]/).slice(1).join(':').trim()
    return [first, ...lines.slice(index + 1, until)].filter(Boolean).join('\n')
  }
  const result = {
    name, prose,
    details: details || lines.slice(0, start < 0 ? 8 : start)
      .filter(s => s.length < 120 && /\d/.test(s) && /serves?|servings?|yield|portions?|personnes?|personen|prep|cook time|temps|zeit|min\b|stunden/i.test(s))
      .slice(-6).join('\n'),
    ingredients: ingredients || content(start, method < 0 ? end : method)
      || collect(node => node.attrs.id === 'ingredients' || /ingredients|zutaten/.test(node.attrs.class)),
    steps: steps || content(method, end)
      || collect(node => /instructions|directions|zubereitung|preparation/.test(node.attrs.class)),
  }
  if (!result.ingredients) {
    const list = text(first(root, node => node.tag === 'ul'))
    if (list && (isCard(root) || list.split('\n').some(line => quantityStart.test(line)))) {
      result.ingredients = list
    } else if (method > 0) {
      result.ingredients = lines.slice(0, method).filter(line => quantityStart.test(line)).join('\n')
    }
  }
  if (!result.steps && result.ingredients) {
    result.steps = text(first(root, node => node.tag === 'ol'))
    if (result.steps && result.ingredients.endsWith(result.steps)) {
      result.ingredients = result.ingredients.slice(0, -result.steps.length).trim()
    }
    if (!result.steps && !isCard(root) && start === -1 && !ingredients) result.ingredients = ''
  }
  return result
}

export function recipePageText(html) {
  if (typeof html !== 'string' || !html.trim()) return ''
  const scripts = []
  const page = readable(parse(html), scripts)
  const schema = structured(scripts)
  if (schema?.name && schema.ingredients && schema.steps) return format(schema)
  const title = text(first(page, node => node.tag === 'h1'))
    || first(page, node => node.attrs.property === 'og:title')?.attrs.content
    || text(first(page, node => node.tag === 'title'))
  if (schema?.ingredients && schema.steps) return format({ ...schema, name: schema.name || title })

  let partial = schema
  let prose
  for (const matches of [isCard, node => node.tag === 'article', node => node.tag === 'main', node => node.tag === 'body']) {
    for (const node of select(page, matches, 6)) {
      const result = visible(node)
      if (!prose && result.prose) prose = result.prose
      if (result.ingredients && result.steps) return format({ ...result, name: result.name || title })
      if (result.ingredients || result.steps) {
        if (schema && (schema.ingredients || result.ingredients) && (schema.steps || result.steps)) {
          return format({
            name: schema.name || result.name || title,
            details: schema.details || result.details,
            ingredients: schema.ingredients || result.ingredients,
            steps: schema.steps || result.steps,
          })
        }
        partial ??= result
      }
    }
  }
  if (prose) return (title && !prose.startsWith(title) ? title + '\n' + prose : prose).slice(0, limit)
  return partial ? format({ ...partial, name: partial.name || title }) : ''
}
