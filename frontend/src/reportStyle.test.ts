import { describe, expect, it } from 'vitest'
import { labelKind, rehypeReportStyle } from './reportStyle'

type N = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: N[] }
const el = (tagName: string, children: N[] = [], properties: Record<string, unknown> = {}): N => ({
  type: 'element',
  tagName,
  properties,
  children,
})
const text = (value: string): N => ({ type: 'text', value })
const row = (n: number) => el('tr', Array.from({ length: n }, () => el('td', [text('x')])))

describe('report style', () => {
  it('names labels for pros, cons and things to check', () => {
    expect(labelKind('Pluspunten')).toBe('plus')
    expect(labelKind('Minpunten:')).toBe('min')
    expect(labelKind('Bij de bezichtiging')).toBe('todo')
    expect(labelKind('Vóór het bieden:')).toBe('todo')
    expect(labelKind('Indeling')).toBe('')
  })

  it('marks the byline, labels and leads, and boxes tables', () => {
    const tree = el('root', [
      el('h1', [text('Huis')]),
      text('\n'),
      el('p', [text('Nov 23 · Bram')]),
      el('p', [el('strong', [text('Pluspunten')])]),
      el('p', [el('strong', [text('Minpunten:')]), text(' klein')]),
      el('p', [text('Gewoon '), el('strong', [text('vet')])]),
      el('table', [el('tbody', [row(2)])]),
      el('table', [el('tbody', [row(3)])]),
    ])
    rehypeReportStyle()(tree)
    const [, , byline, label, lead, plain, facts, wide] = tree.children!
    expect(byline.properties?.className).toEqual(['md-byline'])
    expect(label.properties?.className).toEqual(['md-label', 'md-plus'])
    expect(lead.properties?.className).toEqual(['md-lead', 'md-min'])
    expect(plain.properties?.className).toBeUndefined()
    expect(facts).toMatchObject({ tagName: 'div', properties: { className: ['md-table', 'md-facts'] } })
    expect(facts.children![0].tagName).toBe('table')
    expect(wide.properties?.className).toEqual(['md-table'])
  })
})
