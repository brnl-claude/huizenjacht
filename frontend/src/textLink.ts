/**
 * Links to a piece of text in a report: `#/huis/<id>/rapport?tekst=…` in the app and
 * `/gedeeld/<token>?tekst=…#gemarkeerd` on a shared page. A long piece is stored as its start
 * (`tekst`) and its end (`tot`), so the link stays short. Matching ignores all whitespace, since
 * a selection across paragraphs or table cells has other line breaks than the page itself.
 * backend/app/publiek.py (mark_quote) finds the text the same way.
 */

export type Quote = { tekst: string; tot?: string }

/** Up to this many characters the whole text goes in the link. */
const WHOLE = 160
/** Otherwise this many characters of the start and of the end. */
const PART = 70

export function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function quoteOf(selected: string): Quote | null {
  const text = squash(selected)
  if (!text) return null
  if (text.length <= WHOLE) return { tekst: text }
  return { tekst: text.slice(0, PART).trim(), tot: text.slice(-PART).trim() }
}

export function quoteQuery(q: Quote): string {
  const p = new URLSearchParams({ tekst: q.tekst })
  if (q.tot) p.set('tot', q.tot)
  return p.toString()
}

export function parseQuote(query: string | null | undefined): Quote | null {
  if (!query) return null
  const p = new URLSearchParams(query)
  const tekst = squash(p.get('tekst') ?? '')
  if (!tekst) return null
  const tot = squash(p.get('tot') ?? '')
  return tot ? { tekst, tot } : { tekst }
}

const compact = (s: string) => s.replace(/\s+/g, '')

/** Where the quote is in `chars` (a text without whitespace): [start, end), or null. */
export function findQuote(chars: string, q: Quote): [number, number] | null {
  const start = chars.indexOf(compact(q.tekst))
  if (start < 0 || !compact(q.tekst)) return null
  let end = start + compact(q.tekst).length
  if (q.tot) {
    const at = chars.indexOf(compact(q.tot), end)
    if (at < 0) return null
    end = at + compact(q.tot).length
  }
  return [start, end]
}

/** The range of the quote in the text under `root`, or null when the text is not (or no longer) there. */
export function rangeOf(root: Node, q: Quote): Range | null {
  const nodes: Text[] = []
  const at: [number, number][] = [] // per non-whitespace character: [node, offset]
  let chars = ''
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent ?? ''
    nodes.push(n as Text)
    for (let i = 0; i < text.length; i++) {
      if (/\s/.test(text[i])) continue
      chars += text[i]
      at.push([nodes.length - 1, i])
    }
  }
  const found = findQuote(chars, q)
  if (!found) return null
  const [s, e] = found
  const range = document.createRange()
  range.setStart(nodes[at[s][0]], at[s][1])
  range.setEnd(nodes[at[e - 1][0]], at[e - 1][1] + 1)
  return range
}

/** Mark the range in yellow; without the CSS highlight API, select it instead. */
export function highlight(range: Range | null): void {
  const css = (globalThis as { CSS?: { highlights?: Map<string, unknown> } }).CSS
  const Highlight = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight
  if (css?.highlights && Highlight) {
    if (range) css.highlights.set('hj-quote', new Highlight(range))
    else css.highlights.delete('hj-quote')
  } else if (range) {
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
  }
}

const BLOCK = /^(P|DIV|LI|UL|OL|TD|TH|TR|TABLE|H[1-6]|BLOCKQUOTE|PRE|DT|DD|DL|SECTION|ARTICLE)$/

/** The nearest block element around a node: text in another block gets a space in between. */
function blockOf(node: Node): Node | null {
  for (let n = node.parentNode; n; n = n.parentNode) {
    if (n.nodeType === 1 && BLOCK.test((n as Element).tagName)) return n
  }
  return null
}

/**
 * The text a selection covers, as it is in the report. Not `Selection.toString()`: that gives
 * the text as shown, so in upper case under `text-transform`, and browsers leave out pieces
 * such as an abbreviation with a tip. This reads the text nodes themselves.
 */
export function rangeText(range: Range): string {
  const root = range.commonAncestorContainer
  if (root.nodeType === 3) return (root.textContent ?? '').slice(range.startOffset, range.endOffset)
  let text = ''
  let lastBlock: Node | null | undefined
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!range.intersectsNode(n)) continue
    let piece = n.textContent ?? ''
    if (n === range.endContainer) piece = piece.slice(0, range.endOffset)
    if (n === range.startContainer) piece = piece.slice(range.startOffset)
    const block = blockOf(n)
    if (lastBlock !== undefined && block !== lastBlock) text += ' '
    lastBlock = block
    text += piece
  }
  return text
}
