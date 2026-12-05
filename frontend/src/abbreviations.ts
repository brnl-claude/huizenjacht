/**
 * Abbreviations in a report, explained in a tooltip.
 *
 * A report defines them anywhere in its Markdown, one per line, as in PHP Markdown Extra and
 * Python-Markdown:
 *
 *     *[OV]: Openbaar vervoer
 *     *[VvE]: Vereniging van Eigenaars
 *
 * Those lines do not show. Every place the abbreviation appears as a whole word (case counts,
 * outside code and links) gets a dotted underline and its meaning as a tip: on hover, on focus
 * and on a tap. The report ends with the list of abbreviations it uses.
 *
 * Also a single place, as a link title to nowhere: `[OV](# "Openbaar vervoer")`. Raw HTML such
 * as <abbr> stays text, as all HTML in reports does.
 *
 * backend/app/publiek.py does the same for the shared page; keep the two alike.
 */

export type Abbreviations = Map<string, string>

const DEFINITION = /^ {0,3}\*\[([^\]\n]+)\]:[ \t]*(.*?)\s*$/

/** The report without its definition lines, and the abbreviations they define. */
export function splitAbbreviations(body: string): { body: string; abbreviations: Abbreviations } {
  const abbreviations: Abbreviations = new Map()
  const kept: string[] = []
  let fence = false
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    const m = !fence && DEFINITION.exec(line)
    if (m && m[1].trim() && m[2]) {
      abbreviations.set(m[1].trim(), m[2])
      continue
    }
    kept.push(line)
  }
  return { body: abbreviations.size ? kept.join('\n') : body, abbreviations }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A pattern that finds the abbreviations as whole words, longest first; null without any. */
export function abbreviationPattern(abbreviations: Abbreviations): RegExp | null {
  if (!abbreviations.size) return null
  const keys = [...abbreviations.keys()].sort((a, b) => b.length - a.length).map(escape)
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${keys.join('|')})(?![\\p{L}\\p{N}_])`, 'gu')
}

/** Text cut into plain pieces and abbreviations. */
export function splitText(text: string, pattern: RegExp): (string | { abbr: string })[] {
  const parts: (string | { abbr: string })[] = []
  let at = 0
  for (const m of text.matchAll(pattern)) {
    if (m.index > at) parts.push(text.slice(at, m.index))
    parts.push({ abbr: m[0] })
    at = m.index + m[0].length
  }
  if (at < text.length) parts.push(text.slice(at))
  return parts
}

// The bits of a HTML tree (hast) that the plugin below touches.
type Node = {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: Node[]
}

// No tips inside these: code means what it says, a link has its own action, and a heading
// looks calmer without (the text below it names the abbreviation again).
const SKIP = new Set(['code', 'pre', 'a', 'abbr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

/** A rehype plugin for react-markdown that puts each abbreviation in an <abbr> with a tip. */
export function rehypeAbbreviations(abbreviations: Abbreviations) {
  const pattern = abbreviationPattern(abbreviations)
  return () => (tree: Node) => {
    if (!pattern) return
    const walk = (node: Node) => {
      if (!node.children) return
      node.children = node.children.flatMap((child) => {
        if (child.type === 'element') {
          if (!SKIP.has(child.tagName ?? '')) walk(child)
          return [child]
        }
        if (child.type !== 'text' || !child.value) return [child]
        const parts = splitText(child.value, pattern)
        if (parts.length === 1 && typeof parts[0] === 'string') return [child]
        return parts.map((p) =>
          typeof p === 'string'
            ? { type: 'text', value: p }
            : abbrElement(p.abbr, abbreviations.get(p.abbr) ?? ''),
        )
      })
    }
    walk(tree)
  }
}

function abbrElement(text: string, meaning: string): Node {
  return {
    type: 'element',
    tagName: 'abbr',
    // tabIndex: reachable with the keyboard, and on a phone a tap gives the focus.
    properties: { dataTip: meaning, tabIndex: 0 },
    children: [{ type: 'text', value: text }],
  }
}
