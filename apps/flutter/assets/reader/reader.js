// Hearth's EPUB reader, inside a WebView (stage 2 build 5). It shows Kavita's own book-page HTML, so XPaths line
// up with Kavita's web reader: a position (`bookScrollId`) or a highlight made here is placed by Kavita exactly where
// one made there would be. Kavita's forms, from its source (v0.9.1.4):
// - an XPath is lower-case tags with a 1-based index among siblings of the same tag, rooted at `//body` = the page's
//   root <div> (the first child of `.book-content`): `//body/div[1]/blockquote[3]`;
// - a highlight names its first and last elements; Kavita finds `selectedText` in their text and wraps it in
//   <app-epub-highlight id="epub-highlight-N"> (AnnotationHelper.cs, mirrored in drawHighlights below).
// Dart talks to it with Hearth.*; it answers through the `HearthBridge` channel with JSON messages.
;(function (root) {
  'use strict'

  // ---------------------------------------------------------------- XPaths (pure, tested with node --test)

  /** Inline tags a selection is lifted out of, so its XPath names the paragraph (Kavita does the same on its side). */
  const INLINE = new Set(['em', 'strong', 'i', 'b', 'span', 'a', 'cite', 'u', 'sup', 'sub', 'small', 'font', 'q', 'abbr', 'app-epub-highlight'])
  /** Kavita's own list (AnnotationHelper.InlineTags), for drawing highlights exactly as it does. */
  const KAVITA_INLINE = new Set(['em', 'strong', 'i', 'b', 'span', 'a', 'cite'])

  const tagOf = el => el.tagName.toLowerCase()
  const elementChildren = el => Array.prototype.filter.call(el.childNodes, n => n.nodeType === 1)

  function xpathOf(el, pageRoot) {
    if (!el || el === pageRoot) return '//body'
    const parent = el.parentElement
    if (!parent) return '//body'
    let i = 1
    for (const s of elementChildren(parent)) {
      if (s === el) break
      if (tagOf(s) === tagOf(el)) i++
    }
    return `${xpathOf(parent, pageRoot)}/${tagOf(el)}[${i}]`
  }

  /**
   * The element an XPath names, or null. A step that no longer exists (Kavita rebuilt a highlighted paragraph as plain
   * text, so its <span> is gone) gives the deepest element found on the way.
   */
  function elementAt(xpath, pageRoot) {
    if (!xpath || !pageRoot) return null
    const id = /^id\("([^"]+)"\)$/.exec(xpath)
    if (id) return pageRoot.querySelectorAll('[id]').length ? [...pageRoot.querySelectorAll('[id]')].find(e => e.getAttribute('id') === id[1]) || null : null
    const steps = xpath.toLowerCase().replace(/^\/\/(html(\[1\])?\/)?body(\[1\])?/, '').split('/').filter(Boolean)
    let el = pageRoot
    for (const step of steps) {
      const m = /^([a-z0-9_:-]+)(?:\[(\d+)\])?$/.exec(step)
      if (!m) return el === pageRoot ? null : el
      const next = elementChildren(el).filter(c => tagOf(c) === m[1])[(m[2] ? +m[2] : 1) - 1]
      if (!next) return el === pageRoot ? null : el
      el = next
    }
    return el
  }

  /** The nearest ancestor (or self) that isn't inline, below the page root. */
  function blockOf(node, pageRoot, inline = INLINE) {
    let el = node && node.nodeType === 1 ? node : node && node.parentElement
    while (el && el !== pageRoot && inline.has(tagOf(el)) && el.parentElement) el = el.parentElement
    return el
  }

  /** Kavita's GetElementsInRange: from start along its siblings to end (only elements; all following if end isn't one). */
  function elementsBetween(start, end) {
    if (start === end) return [start]
    const out = []
    let cur = start
    while (cur && cur !== end) {
      if (cur.nodeType === 1) out.push(cur)
      cur = cur.nextSibling
    }
    if (cur === end) out.push(end)
    return out
  }

  /** The characters of `el`'s text before the boundary (`node`, `offset`), as a Range counts it. */
  function offsetIn(el, node, offset) {
    // Text before `node` inside `el`, in document order.
    let n = 0
    let found = false
    ;(function walk(x) {
      for (const c of x.childNodes) {
        if (found) return
        if (c === node) { found = true; return }
        if (c.nodeType === 3) n += c.data.length
        else walk(c)
      }
    })(el)
    if (node === el) n = 0
    if (node.nodeType === 3) return n + offset
    // An element boundary: plus the text of its first `offset` children.
    return n + Array.prototype.slice.call(node.childNodes, 0, offset).reduce((t, c) => t + c.textContent.length, 0)
  }

  /**
   * A selection's first and last blocks as Kavita XPaths, and its text with a newline between paragraphs, as
   * Kavita's web reader saves it. A Range's own text glues touching paragraphs together ("end.Start"), which Kavita
   * (joining paragraphs with blank lines) then can't find, so the highlight would never be placed.
   */
  function selectionXPaths(range, pageRoot) {
    const start = blockOf(range.startContainer, pageRoot)
    const end = blockOf(range.endContainer, pageRoot)
    let text = range.toString()
    if (start && end && start !== end && start.parentElement === end.parentElement && range.startOffset !== undefined) {
      const els = elementsBetween(start, end)
      if (els[els.length - 1] === end) {
        const parts = els.map(e => e.textContent)
        parts[0] = parts[0].slice(offsetIn(start, range.startContainer, range.startOffset))
        parts[parts.length - 1] = parts[parts.length - 1].slice(0, offsetIn(end, range.endContainer, range.endOffset))
        text = parts.join('\n')
      }
    }
    return { xPath: xpathOf(start, pageRoot), endingXPath: xpathOf(end, pageRoot), text }
  }

  // ---------------------------------------------------------------- highlights, as Kavita draws them

  const WS = /\s/
  const normalize = s => s.trim().replace(/\s+/g, ' ')

  /** Kavita's MapNormalizedPositionToOriginal, character for character. */
  function toOriginal(original, normalizedPos) {
    if (normalizedPos >= normalize(original).length) return original.length
    let o = 0
    let n = 0
    while (o < original.length && WS.test(original[o])) o++
    while (o < original.length && n < normalizedPos) {
      if (WS.test(original[o])) { while (o < original.length && WS.test(original[o])) o++ } else o++
      n++
    }
    return o
  }

  /** Replaces an element's content by its text, with [from, to) wrapped (Kavita rebuilds the paragraph as plain text). */
  function wrap(el, parts) {
    const doc = el.ownerDocument
    const text = el.textContent
    while (el.firstChild) el.removeChild(el.firstChild)
    let at = 0
    for (const { from, to, id, color } of parts) {
      if (from > at) el.appendChild(doc.createTextNode(text.slice(at, from)))
      const h = doc.createElement('app-epub-highlight')
      h.setAttribute('data-hl', String(id))
      if (color) h.setAttribute('data-color', color)
      h.textContent = text.slice(from, to)
      el.appendChild(h)
      at = to
    }
    if (at < text.length) el.appendChild(doc.createTextNode(text.slice(at)))
  }

  /**
   * Draws highlights the way Kavita's server does (so Hearth's not-yet-sent ones look like Kavita's): one-element
   * highlights grouped per element, then the others one by one. `{ id, xPath, endingXPath, text, color }`.
   */
  function drawHighlights(pageRoot, list) {
    const single = new Map()
    for (const h of list) if (h.xPath && h.xPath === h.endingXPath) single.set(h.xPath, [...(single.get(h.xPath) || []), h])
    for (const [xp, hs] of single) {
      const el = elementAt(xp, pageRoot)
      if (!el) continue
      const original = el.textContent
      const n = normalize(original)
      const parts = hs.map(h => ({ h, at: n.indexOf(normalize(h.text)) })).filter(x => x.at >= 0).sort((a, b) => a.at - b.at)
        // Kavita takes the end as start + the raw selected text's length.
        .map(({ h, at }) => ({ from: toOriginal(original, at), to: toOriginal(original, at + h.text.length), id: h.id, color: h.color }))
      if (parts.length) wrap(el, parts)
    }
    for (const h of list) {
      if (!h.xPath || !h.endingXPath || h.xPath === h.endingXPath) continue
      const start = blockOf(elementAt(h.xPath, pageRoot), pageRoot, KAVITA_INLINE)
      const end = blockOf(elementAt(h.endingXPath, pageRoot), pageRoot, KAVITA_INLINE)
      if (!start || !end) continue
      const els = elementsBetween(start, end)
      const full = els.map(e => e.textContent).join('\n\n')
      const pos = normalize(full).indexOf(normalize(h.text))
      if (pos < 0) continue
      const from = toOriginal(full, pos)
      const to = toOriginal(full, pos + normalize(h.text).length)
      // Kavita maps positions back without the "\n\n" it joined with, so later paragraphs shift: kept, to match.
      let at = 0
      for (const e of els) {
        const len = e.textContent.length
        const a = Math.max(from - at, 0)
        const b = Math.min(to - at, len)
        if (b > a) wrap(e, [{ from: a, to: b, id: h.id, color: h.color }])
        at += len
      }
    }
  }
  const drawHighlight = (pageRoot, h) => drawHighlights(pageRoot, [h])

  const api = { xpathOf, elementAt, blockOf, elementsBetween, selectionXPaths, drawHighlights, drawHighlight, normalize }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof window === 'undefined' || !root.document || !root.document.getElementById('pages')) return

  // ---------------------------------------------------------------- the page in the WebView

  const doc = root.document
  const pagesEl = doc.getElementById('pages')
  const post = msg => { try { root.HearthBridge.postMessage(JSON.stringify(msg)) } catch (e) { /* no Dart side (a browser) */ } }
  const state = { mode: 'scroll', loaded: [], waiting: { next: false, prev: false }, lastPos: 0, lastActivity: 0, colors: {}, selTimer: 0, column: 0 }

  const sectionOf = page => pagesEl.querySelector(`section[data-page="${page}"]`)
  const pageRootOf = node => {
    const el = node && (node.nodeType === 1 ? node : node.parentElement)
    const s = el && el.closest('section.book-content')
    return s ? { page: +s.getAttribute('data-page'), root: s.firstElementChild } : null
  }

  function makeSection(page, html) {
    const s = doc.createElement('section')
    s.className = 'book-content'
    s.setAttribute('data-page', String(page))
    s.innerHTML = html
    paint(s)
    return s
  }

  /** Kavita's injected highlights take their colour from Dart's map (annotation id → colour). */
  function paint(scope) {
    for (const h of scope.querySelectorAll('app-epub-highlight')) {
      const c = state.colors[h.getAttribute('data-hl') || (h.id || '').slice('epub-highlight-'.length)]
      if (c) h.setAttribute('data-color', c)
    }
  }

  /** Takes a highlight out of the page (deleted), leaving its words. */
  function unwrap(id) {
    for (const h of pagesEl.querySelectorAll(`app-epub-highlight[data-hl="${id}"], app-epub-highlight#epub-highlight-${id}`)) {
      h.replaceWith(doc.createTextNode(h.textContent))
    }
  }

  function applySettings(s) {
    const r = doc.documentElement
    if (s.mode) { state.mode = s.mode; r.setAttribute('data-mode', s.mode) }
    if (s.theme) r.setAttribute('data-theme', s.theme)
    if (s.font) r.style.setProperty('--font', s.font)
    if (s.size) r.style.setProperty('--size', `${s.size}px`)
    if (s.lineHeight) r.style.setProperty('--line', String(s.lineHeight))
    if (s.margin !== undefined) r.style.setProperty('--margin', `${s.margin}px`)
    if (s.maxWidth !== undefined) r.style.setProperty('--maxw', s.maxWidth ? `calc(${s.maxWidth}ch + ${2 * (s.margin || 0)}px)` : 'none')
    if (s.topInset !== undefined) r.style.setProperty('--top', `${s.topInset}px`)
    if (s.bottomInset !== undefined) r.style.setProperty('--bottom', `${s.bottomInset}px`)
    if (s.columns) r.style.setProperty('--columns', String(s.columns))
  }

  // -------- where the user is

  /** The first element on screen, as Kavita's bookScrollId: a paragraph-like block of the topmost visible page. */
  function topElement() {
    const top = parseFloat(getComputedStyle(doc.documentElement).getPropertyValue('--top')) || 0
    const x = state.mode === 'paged' ? Math.min(root.innerWidth / 2, 80) : root.innerWidth / 2
    const container = el => elementChildren(el).some(c => !INLINE.has(tagOf(c)) && c.textContent.trim())
    // The first paragraph-like element under the point, probing down past margins between paragraphs.
    for (let y = top + 8; y < top + 260; y += 12) {
      const at = doc.elementFromPoint(x, y)
      const p = pageRootOf(at)
      if (!p) continue
      const el = blockOf(at, p.root)
      if (!el || el === p.root || container(el)) continue
      return { page: p.page, xpath: xpathOf(el, p.root), el }
    }
    return null
  }

  function where() {
    const t = topElement()
    if (!t) return null
    const s = sectionOf(t.page)
    let progress = 0
    if (state.mode === 'paged') {
      const cols = Math.max(1, Math.round(pagesEl.scrollWidth / pagesEl.clientWidth))
      progress = Math.min(1, state.column / cols)
    } else if (s) {
      const r = s.getBoundingClientRect()
      progress = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height)))
    }
    return { page: t.page, xpath: t.xpath, progress }
  }

  function reportPosition(force) {
    const now = Date.now()
    if (!force && now - state.lastPos < 2000) { clearTimeout(state.posTimer); state.posTimer = setTimeout(() => reportPosition(true), 2000); return }
    state.lastPos = now
    const w = where()
    if (w) post({ type: 'position', page: w.page, xpath: w.xpath, progress: w.progress })
  }

  function activity() {
    const now = Date.now()
    if (now - state.lastActivity < 30000) return
    state.lastActivity = now
    post({ type: 'activity' })
  }

  // -------- moving between Kavita's pages

  function nearEdges() {
    if (state.mode !== 'scroll') return
    const se = doc.scrollingElement
    const first = state.loaded[0]
    const last = state.loaded[state.loaded.length - 1]
    if (se.scrollTop + root.innerHeight > se.scrollHeight - root.innerHeight * 1.5 && !state.waiting.next) {
      state.waiting.next = true
      post({ type: 'edge', dir: 'next', page: last })
    }
    if (se.scrollTop < root.innerHeight && first > 0 && !state.waiting.prev) {
      state.waiting.prev = true
      post({ type: 'edge', dir: 'prev', page: first })
    }
  }

  function scrollToEl(el) {
    if (!el) return
    if (state.mode === 'paged') {
      const w = pagesEl.clientWidth
      state.column = Math.floor((el.getBoundingClientRect().left + pagesEl.scrollLeft) / w)
      pagesEl.scrollLeft = state.column * w
    } else {
      const top = parseFloat(getComputedStyle(doc.documentElement).getPropertyValue('--top')) || 0
      // Flush with the top edge: topElement() then reads back this same element, so reopening never drifts back.
      doc.scrollingElement.scrollTop += Math.ceil(el.getBoundingClientRect().top - top)
    }
  }

  function turn(dir) {
    if (state.mode !== 'paged') return
    const w = pagesEl.clientWidth
    const cols = Math.max(1, Math.round(pagesEl.scrollWidth / w))
    const next = state.column + dir
    if (next < 0) return post({ type: 'edge', dir: 'prev', page: state.loaded[0] })
    if (next >= cols) return post({ type: 'edge', dir: 'next', page: state.loaded[0] })
    state.column = next
    pagesEl.scrollLeft = next * w
    reportPosition(true)
    activity()
  }

  // -------- events

  root.addEventListener('scroll', () => { activity(); reportPosition(false); nearEdges() }, { passive: true })
  for (const ev of ['touchstart', 'mousedown', 'keydown', 'wheel']) root.addEventListener(ev, activity, { passive: true })

  let touch = null
  root.addEventListener('touchstart', e => { const t = e.touches[0]; touch = { x: t.clientX, y: t.clientY, at: Date.now() } }, { passive: true })
  root.addEventListener('touchend', e => {
    if (!touch || state.mode !== 'paged') return
    const t = e.changedTouches[0]
    const dx = t.clientX - touch.x
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(t.clientY - touch.y) && Date.now() - touch.at < 800) turn(dx < 0 ? 1 : -1)
    touch = null
  }, { passive: true })

  doc.addEventListener('click', e => {
    const sel = root.getSelection()
    if (sel && !sel.isCollapsed) return
    const hl = e.target.closest && e.target.closest('app-epub-highlight')
    if (hl) {
      const id = hl.getAttribute('data-hl') || (hl.id || '').replace('epub-highlight-', '')
      return post({ type: 'tapHighlight', id })
    }
    const link = e.target.closest && e.target.closest('a[kavita-page]')
    if (link) { e.preventDefault(); return post({ type: 'link', page: +link.getAttribute('kavita-page'), part: link.getAttribute('kavita-part') || null }) }
    const x = e.clientX / root.innerWidth
    if (state.mode === 'paged' && x < 0.25) return turn(-1)
    if (state.mode === 'paged' && x > 0.75) return turn(1)
    post({ type: 'tap', zone: 'middle' })
  })

  doc.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) { if (state.mode === 'paged') { e.preventDefault(); turn(1) } }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) { if (state.mode === 'paged') { e.preventDefault(); turn(-1) } }
  })

  doc.addEventListener('selectionchange', () => {
    clearTimeout(state.selTimer)
    state.selTimer = setTimeout(() => {
      const sel = root.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount || !sel.toString().trim()) return post({ type: 'selection', clear: true })
      const range = sel.getRangeAt(0)
      const a = pageRootOf(range.startContainer)
      const b = pageRootOf(range.endContainer)
      // Kavita keeps a highlight on one page.
      if (!a || !b || a.page !== b.page) return post({ type: 'selection', clear: true })
      const r = range.getBoundingClientRect()
      post({ type: 'selection', page: a.page, ...selectionXPaths(range, a.root), rect: { x: r.left, y: r.top, w: r.width, h: r.height } })
    }, 450)
  })

  // ---------------------------------------------------------------- what Dart calls

  root.Hearth = Object.assign(api, {
    /** Shows `pages` ([{page, html}]) with `settings`, at `at` ({page, xpath} or {page, toEnd}). */
    open(pages, settings, at) {
      applySettings(settings || {})
      pagesEl.innerHTML = ''
      state.loaded = []
      state.column = 0
      for (const p of pages) { pagesEl.appendChild(makeSection(p.page, p.html)); state.loaded.push(p.page) }
      state.waiting = { next: false, prev: false }
      requestAnimationFrame(() => {
        const s = at && sectionOf(at.page)
        if (at && at.toEnd && state.mode === 'paged') {
          const w = pagesEl.clientWidth
          state.column = Math.max(0, Math.round(pagesEl.scrollWidth / w) - 1)
          pagesEl.scrollLeft = state.column * w
        } else if (s) {
          scrollToEl((at.xpath && elementAt(at.xpath, s.firstElementChild)) || s)
        } else doc.scrollingElement.scrollTop = 0
        doc.documentElement.classList.add('ready')
        reportPosition(true)
        nearEdges()
      })
    },
    /** The next page under the last one (scroll mode). */
    append(page, html) {
      if (state.loaded.includes(page)) { state.waiting.next = false; return }
      pagesEl.appendChild(makeSection(page, html))
      state.loaded.push(page)
      state.waiting.next = false
      nearEdges()
    },
    /** The previous page above the first one, keeping what's on screen where it is. */
    prepend(page, html) {
      if (state.loaded.includes(page)) { state.waiting.prev = false; return }
      const se = doc.scrollingElement
      const before = se.scrollHeight
      pagesEl.insertBefore(makeSection(page, html), pagesEl.firstChild)
      se.scrollTop += se.scrollHeight - before
      state.loaded.unshift(page)
      state.waiting.prev = false
    },
    /** No more pages that way (the end of the book or no network): stop asking. */
    noMore(dir) { state.waiting[dir] = 'done' },
    settings(s) {
      const keep = where()
      applySettings(s)
      if (keep) requestAnimationFrame(() => Hearth.scrollToXPath(keep.page, keep.xpath))
    },
    scrollToXPath(page, xpath) {
      const s = sectionOf(page)
      if (!s) return false
      scrollToEl(elementAt(xpath, s.firstElementChild) || s)
      reportPosition(true)
      return true
    },
    /** Annotation id → colour, for the highlights Kavita put in its pages. */
    colors(map) { state.colors = map || {}; paint(pagesEl) },
    /** Highlights Kavita hasn't got yet (made offline, or still being sent). */
    draw(page, list) { const s = sectionOf(page); if (s) { drawHighlights(s.firstElementChild, list); paint(s) } },
    /** A highlight now known by Kavita's id (it was drawn under Hearth's own), or deleted (to null). */
    rename(from, to) { for (const h of pagesEl.querySelectorAll(`app-epub-highlight[data-hl="${from}"]`)) h.setAttribute('data-hl', String(to)); paint(pagesEl) },
    remove(id) { unwrap(id) },
    clearSelection() { const s = root.getSelection(); if (s) s.removeAllRanges() },
    next() { turn(1) },
    prev() { turn(-1) },
    where,
  })
  post({ type: 'ready' })
})(typeof window !== 'undefined' ? window : globalThis)
