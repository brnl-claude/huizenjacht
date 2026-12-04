/**
 * Classes for the report, so it reads as sections instead of a wall of text (index.css,
 * "Report"). Only classes and one wrapper per table: the text stays the same, so links to a
 * piece of text (textLink.ts) and the table of contents keep working.
 *
 * - The short line under the title (date, author) is a byline.
 * - A paragraph that is only bold text ("**Pluspunten**") is a label above what follows.
 * - A paragraph that starts with bold text ("**Minpunten:** ...") gets that text as a label.
 * - Labels for pros, cons and things to check get a colour (md-plus, md-min, md-todo).
 * - Each table sits in a box that scrolls sideways; a table with two columns (kenmerk, waarde)
 *   is a list of facts and stacks on a phone.
 */

// The bits of a HTML tree (hast) that the plugin touches.
type Node = {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: Node[]
}

const isBlank = (n: Node) => n.type === 'text' && !n.value?.trim()

export function textOf(n: Node): string {
  if (n.type === 'text') return n.value ?? ''
  return (n.children ?? []).map(textOf).join('')
}

/** The colour of a label, from its words; '' for a plain one. */
export function labelKind(label: string): '' | 'plus' | 'min' | 'todo' {
  const t = label.trim().toLowerCase()
  if (/^(plus|voordel|sterk|positief|goed nieuws)/.test(t)) return 'plus'
  if (/^(min|nade|zwak|negatief|risico|let op|waarschuwing)/.test(t)) return 'min'
  if (/(bezichtiging|vóór het bieden|voor het bieden|navragen|open punt|aandachtspunt|te doen|actie)/.test(t))
    return 'todo'
  return ''
}

function addClass(n: Node, ...names: string[]) {
  n.properties ??= {}
  const now = n.properties.className
  const list = Array.isArray(now) ? (now as string[]) : typeof now === 'string' ? now.split(' ') : []
  n.properties.className = [...list, ...names.filter(Boolean)]
}

function columns(table: Node): number {
  for (const section of table.children ?? []) {
    for (const row of section.children ?? []) {
      if (row.tagName === 'tr') return (row.children ?? []).filter((c) => c.type === 'element').length
    }
  }
  return 0
}

function styleParagraph(p: Node) {
  const kids = (p.children ?? []).filter((c) => !isBlank(c))
  const first = kids[0]
  if (!first || first.type !== 'element' || first.tagName !== 'strong') return
  const label = textOf(first)
  const kind = labelKind(label)
  if (kids.length === 1) addClass(p, 'md-label', kind && `md-${kind}`)
  else addClass(p, 'md-lead', kind && `md-${kind}`)
}

/** A rehype plugin for react-markdown that adds the classes above. */
export function rehypeReportStyle() {
  return (tree: Node) => {
    const walk = (node: Node) => {
      const kids = node.children
      if (!kids) return
      let previous: Node | undefined
      node.children = kids.map((child) => {
        if (child.type !== 'element') return child
        let out = child
        if (child.tagName === 'p') {
          if (previous?.tagName === 'h1' && textOf(child).trim().length <= 140) addClass(child, 'md-byline')
          else styleParagraph(child)
        } else if (child.tagName === 'table') {
          out = {
            type: 'element',
            tagName: 'div',
            properties: { className: columns(child) === 2 ? ['md-table', 'md-facts'] : ['md-table'] },
            children: [child],
          }
        } else if (child.tagName !== 'pre' && child.tagName !== 'code') {
          walk(child)
        }
        previous = child
        return out
      })
    }
    walk(tree)
  }
}
