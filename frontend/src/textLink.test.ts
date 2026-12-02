import { describe, expect, it } from 'vitest'
import { parseRoute } from './App'
import { reportHeadings } from './HousePage'
import { findQuote, parseQuote, quoteOf, quoteQuery } from './textLink'

describe('quoteOf', () => {
  it('keeps a short piece whole, with tidy whitespace', () => {
    expect(quoteOf('  Het dak\n\nis oud ')).toEqual({ tekst: 'Het dak is oud' })
    expect(quoteOf(' \n ')).toBeNull()
  })
  it('keeps the start and end of a long piece', () => {
    const q = quoteOf('a'.repeat(100) + ' midden ' + 'b'.repeat(100))!
    expect(q.tekst).toBe('a'.repeat(70))
    expect(q.tot).toBe('b'.repeat(70))
  })
})

describe('links', () => {
  it('survive the trip through a link', () => {
    const q = { tekst: 'Dak & goten/zink?', tot: 'einde' }
    expect(parseQuote(quoteQuery(q))).toEqual(q)
    expect(parseQuote('')).toBeNull()
  })
  it('are routed to the report', () => {
    expect(parseRoute(`#/huis/laan-1/rapport?${quoteQuery({ tekst: 'a/b' })}`)).toEqual({
      page: 'house',
      id: 'laan-1',
      tab: 'rapport',
      query: 'tekst=a%2Fb',
    })
    expect(parseRoute('#/huis/laan-1/checklist')).toMatchObject({ tab: 'checklist', query: null })
  })
})

describe('finding the text', () => {
  it('ignores whitespace and needs the end after the start', () => {
    expect(findQuote('Hetdakisoud.', { tekst: 'dak is' })).toEqual([3, 8])
    expect(findQuote('abcdef', { tekst: 'b', tot: 'e' })).toEqual([1, 5])
    expect(findQuote('abcdef', { tekst: 'e', tot: 'b' })).toBeNull()
    expect(findQuote('abc', { tekst: 'x' })).toBeNull()
  })
})

describe('reportHeadings', () => {
  it('lists ## and ### outside code blocks, as plain text', () => {
    const body = '# Titel\n\n## Dak **en** goten ##\n\ntekst\n\n```\n## geen kop\n```\n\n### [Kelder](https://x)\n#### te diep'
    expect(reportHeadings(body)).toEqual([
      { text: 'Dak en goten', level: 2 },
      { text: 'Kelder', level: 3 },
    ])
  })
})
