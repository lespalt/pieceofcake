// Detects instruction language and formats saved steps for the recipe and diagram.
import { franc } from 'franc-min'
import { t } from './i18n.js'
import { convertUnits, scaleInstruction } from './units.js'

const codes = { eng: 'en', fra: 'fr', deu: 'de' }
// A whole recipe gives the detector more context than "Stir well." or "Servir."
const hints = {
  en: /^(?:preheat|bake|cook|mix|add|chop|cut|stir|blend|beat|whisk|combine|serve|fold|fry|heat|season|salt|simmer|let|cool|boil|drain|peel|slice|knead|remove|place|roll|spread|melt|bring|set|cover|toss|leave|enjoy|the)\b/i,
  de: /\b(?:den|die|das|der|ein(?:e[rmns]?)?|und|mit|zum|im|ofen|backofen|vorheizen|schneiden|mischen|vermischen|verrühren|umrühren|rühren|servieren|auspressen|backen|kneten|garen|kochen|lassen|schlagen|schälen|würzen|zugeben|hinzufügen|geben|erhitzen|braten|schmelzen|unterheben|abkühlen|salz|pfeffer|gib|mische|rühre|heize|bestreichen|vorbereiten|abschmecken|schüssel|minuten)\b/i,
  fr: /^(?:préchauff|mélang|ajout|vers|chauff|coup|laiss|mett|plac|port|saupoudr|pel|h[aâ]ch|remu|fouett|incorpor|serv|cuir|fai|sal(?:ez|er)|poivr|batt|étal|réserv|égoutt|couvr|pétri|retir|dégust)\w*\b/i,
}
function strongLanguage(clean) {
  for (const [language, pattern] of Object.entries(hints)) {
    if (pattern.test(clean)) return language
  }
  if (/\b(?:the|and|until|with|into)\b/i.test(clean)) return 'en'
  if (/\b(?:les|aux|avec|dans|puis|des|pour la|jusqu|pendant)\b/i.test(clean)) return 'fr'
}

export function identify(text, fallback) {
  const clean = text.trim().replace(/^\d+[.)]\s*/, '')
  const known = strongLanguage(clean)
  if (known) return known
  if (fallback && clean.length < 24) return fallback
  return codes[franc(clean, { minLength: 2, only: Object.keys(codes) })] || fallback || 'en'
}

// The diagram and method share the same saved wording and scaled measures.
// Opening a recipe and changing preferences are always read-only.
export function renderDirections(steps, target, units, onChange = () => {}, options = {}) {
  const { translation, factor = 1, ingredients = [] } = options
  const list = document.querySelector('#method')
  const labels = []
  list.replaceChildren()
  const main = identify(steps.map(step => step.text).join(' '), target)
  steps.forEach((step, index) => {
    const saved = translation?.steps[index] || step.translations?.[target]
    const tag = Object.keys(step.translations || {}).find(lang => step.translations[lang] === step.text)
    const language = saved && saved !== step.text ? target : identify(step.text, tag || main)
    const text = scaleInstruction(saved || step.text, factor, translation?.ingredients ?? ingredients)
    const label = document.createElement('p')
    label.lang = language
    label.textContent = convertUnits(text, units, language === 'fr' ? 'ca' : language === 'de' ? 'de' : undefined, { prose: true })
    const item = document.createElement('li')
    item.append(label)
    list.append(item)
    labels.push(label.textContent)
  })
  if (!labels.length) {
    const hint = document.createElement('li')
    hint.className = 'hint'
    hint.textContent = t('Edit this recipe to add steps.', 'Modifiez la recette pour ajouter des étapes.')
    list.append(hint)
  }
  onChange(labels)
}
