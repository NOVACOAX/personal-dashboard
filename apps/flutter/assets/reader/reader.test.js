// reader.js's XPath and highlight functions against real Kavita pages (Goosebumps 1, page 2, with the book's words
// replaced; the user's highlight made in Kavita's web reader on 2026-11-26). Run: node --test apps/flutter/assets/reader/
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parseHTML } = require('linkedom')
const R = require('./reader.js')

const FIX = path.join(__dirname, '../../test/fixtures/kavita')
const read = name => fs.readFileSync(path.join(FIX, name), 'utf8')
const norm = s => s.trim().replace(/\s+/g, ' ')

/** A page as the reader holds it: Kavita's HTML inside `.book-content`, whose first child is `//body`. */
function page(file) {
  const { document } = parseHTML(`<!doctype html><html><body><div class="book-content" data-page="2">${read(file)}</div></body></html>`)
  const root = document.querySelector('.book-content').firstElementChild
  return { document, root }
}

test('the XPath of every element round-trips', () => {
  const { root } = page('book-page.html')
  const all = [...root.querySelectorAll('*')]
  assert.ok(all.length > 100)
  for (const el of all) {
    const xp = R.xpathOf(el, root)
    assert.match(xp, /^\/\/body(\/[a-z0-9-]+\[\d+\])+$/)
    assert.equal(R.elementAt(xp, root), el, xp)
  }
  assert.equal(R.xpathOf(root, root), '//body')
})

test("Kavita's form: lower-case tags, 1-based among siblings of the same tag", () => {
  const { root } = page('book-page.html')
  const third = root.querySelectorAll('div.calibre1 > blockquote')[2]
  assert.equal(R.xpathOf(third, root), '//body/div[1]/blockquote[3]')
  assert.equal(R.elementAt('//BODY/DIV[1]/BLOCKQUOTE[3]', root), third)
  // The web reader's scoped form and id("…") work too.
  assert.equal(R.elementAt('//body/div[1]/blockquote[3]', root), third)
})

test("the user's highlight from Kavita's web reader resolves to elements holding its text", () => {
  const { root } = page('book-page.html')
  const a = JSON.parse(read('annotation.json'))
  const start = R.elementAt(a.xPath, root)
  const end = R.elementAt(a.endingXPath, root)
  assert.ok(start && end)
  const els = R.elementsBetween(start, end)
  assert.equal(els.length, 8)
  assert.ok(norm(els.map(e => e.textContent).join('\n\n')).includes(norm(a.selectedText)))
})

test('an XPath into a part Kavita rebuilt still finds its paragraph', () => {
  const { root } = page('book-page-annotated.html')
  // Kavita's own reader wrote span[1] for a highlight starting in italics; that span is gone once the paragraph
  // was highlighted. The paragraph is found instead.
  const el = R.elementAt('//body/div[1]/blockquote[53]/span[1]', root)
  assert.equal(R.xpathOf(el, root), '//body/div[1]/blockquote[53]')
})

test('a selection gives the XPaths of its blocks, out of italics and out of drawn highlights', () => {
  const { root } = page('book-page-annotated.html')
  const hl = root.querySelector('app-epub-highlight')
  const inItalics = page('book-page.html')
  const italic = inItalics.root.querySelector('blockquote span.italic')
  assert.ok(italic)
  const range = { startContainer: italic.firstChild, endContainer: italic.parentElement.nextElementSibling.firstChild, toString: () => 'x y' }
  const s = R.selectionXPaths(range, inItalics.root)
  assert.match(s.xPath, /^\/\/body\/div\[1\]\/blockquote\[\d+\]$/)
  assert.match(s.endingXPath, /^\/\/body\/div\[1\]\/blockquote\[\d+\]$/)
  assert.equal(s.text, 'x y')
  assert.equal(R.xpathOf(R.blockOf(hl.firstChild, root), root), R.xpathOf(hl.parentElement, root))
})

test('highlights Hearth draws cover the same words as the ones Kavita drew', () => {
  const kavita = page('book-page-annotated.html')
  const mine = page('book-page.html')
  for (const a of JSON.parse(read('annotations.json'))) {
    R.drawHighlight(mine.root, { id: a.id, xPath: a.xPath, endingXPath: a.endingXPath, text: a.selectedText, color: 'blue' })
  }
  for (const id of [1, 2, 3]) {
    const want = [...kavita.root.querySelectorAll(`#epub-highlight-${id}`)].map(e => e.textContent)
    const got = [...mine.root.querySelectorAll(`[data-hl="${id}"]`)].map(e => e.textContent)
    assert.ok(want.length > 0, `Kavita drew ${id}`)
    assert.deepEqual(got, want, `highlight ${id}`)
  }
})

test('a highlight whose text is not there draws nothing', () => {
  const { root } = page('book-page.html')
  const before = root.innerHTML
  R.drawHighlight(root, { id: 9, xPath: '//body/div[1]/blockquote[2]', endingXPath: '//body/div[1]/blockquote[3]', text: 'not in this book', color: 'pink' })
  assert.equal(root.innerHTML, before)
})

test('a selection across two touching paragraphs gives text Kavita (and Hearth) can place', () => {
  const { root } = page('book-page.html')
  const bqs = root.querySelectorAll('div.calibre1 > blockquote')
  const a = bqs[1].firstChild
  const b = bqs[2].firstChild
  // What a DOM Range gives: the text nodes glued together, nothing between the paragraphs.
  const glued = a.data.slice(10) + b.data.slice(0, 30)
  const range = { startContainer: a, startOffset: 10, endContainer: b, endOffset: 30, toString: () => glued }
  const s = R.selectionXPaths(range, root)
  assert.equal(s.text, a.data.slice(10) + '\n' + b.data.slice(0, 30))
  R.drawHighlight(root, { id: 'n', xPath: s.xPath, endingXPath: s.endingXPath, text: s.text, color: 'green' })
  assert.equal(root.querySelectorAll('[data-hl="n"]').length, 2)
})

test('a selection ending at an element boundary (after an italic word) counts that word', () => {
  const { root } = page('book-page.html')
  const italic = root.querySelector('blockquote span.italic')
  const bq = italic.parentElement
  const prev = bq.previousElementSibling
  const at = Array.prototype.indexOf.call(bq.childNodes, italic) + 1
  const range = { startContainer: prev.firstChild, startOffset: 0, endContainer: bq, endOffset: at, toString: () => '' }
  const s = R.selectionXPaths(range, root)
  const upTo = Array.prototype.slice.call(bq.childNodes, 0, at).map(c => c.textContent).join('')
  assert.equal(s.text, prev.textContent + '\n' + upTo)
})
