// Checks when pasted text should open a recipe link or remain a text import.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pastedLink } from '../frontend/importer.js'

test('a pasted recipe link can be plain, enclosed in angle brackets or copied as Markdown', () => {
  const url = 'https://example.org/cakes/lemon_(easy)?serves=4&unit=g#recipe'
  for (const value of [url, '  ' + url + '\n', '<' + url + '>', '[Lemon cake](' + url + ')']) {
    assert.equal(pastedLink(value), url)
  }
  assert.equal(pastedLink('HTTP://EXAMPLE.ORG'), 'http://example.org/')
})

test('sources and citations inside a ChatGPT recipe do not turn it into a link import', () => {
  const recipe = '# Lemon ice\n## Ingredients\n- 1 lemon\n## Instructions\n1. Freeze the juice.'
  for (const value of [
    recipe, recipe + '\nSource: https://example.org',
    'https://example.org\n' + recipe, '[Recipe](https://example.org)\n' + recipe,
    'See [this recipe](https://example.org)', 'https://example.org https://example.net'
  ]) assert.equal(pastedLink(value), '')
})

test('only well-formed HTTP links without credentials can be routed to link import', () => {
  for (const value of ['', 'https://', 'file:///path', 'javascript:alert(1)',
    'https://name:password@example.org/recipe', '[Recipe](javascript:alert(1))']) {
    assert.equal(pastedLink(value), '')
  }
})
