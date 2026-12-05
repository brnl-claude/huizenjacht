import { describe, expect, it } from 'vitest'
import { abbreviationPattern, rehypeAbbreviations, splitAbbreviations, splitText } from './abbreviations'

describe('abbreviations', () => {
  it('takes the definition lines out of the report, not those in code', () => {
    const { body, abbreviations } = splitAbbreviations(
      'Het OV.\n\n```\n*[CODE]: blijft\n```\n*[OV]: Openbaar vervoer\n  *[VvE]:   Vereniging van Eigenaars  \n* [geen]: lijst',
    )
    expect([...abbreviations]).toEqual([
      ['OV', 'Openbaar vervoer'],
      ['VvE', 'Vereniging van Eigenaars'],
    ])
    expect(body).toBe('Het OV.\n\n```\n*[CODE]: blijft\n```\n* [geen]: lijst')
  })

  it('leaves a report without definitions alone', () => {
    expect(splitAbbreviations('Gewoon *[x]* tekst').abbreviations.size).toBe(0)
  })

  it('finds whole words only, longest first', () => {
    const pattern = abbreviationPattern(new Map([['HR', 'a'], ['HR++', 'b'], ['OV', 'c']]))!
    expect(splitText("HR++ glas, OVERAL, het OV's en ÖOV", pattern)).toEqual([
      { abbr: 'HR++' },
      ' glas, OVERAL, het ',
      { abbr: 'OV' },
      "'s en ÖOV",
    ])
    expect(abbreviationPattern(new Map())).toBeNull()
  })

  it('wraps them in an abbr with a tip, not inside code or links', () => {
    const tree = {
      type: 'root',
      children: [
        { type: 'element', tagName: 'p', children: [{ type: 'text', value: 'Het OV' }] },
        { type: 'element', tagName: 'code', children: [{ type: 'text', value: 'OV' }] },
        { type: 'element', tagName: 'a', children: [{ type: 'text', value: 'OV' }] },
        { type: 'element', tagName: 'h2', children: [{ type: 'text', value: 'OV' }] },
      ],
    }
    rehypeAbbreviations(new Map([['OV', 'Openbaar vervoer']]))()(tree)
    expect(tree.children[0].children).toEqual([
      { type: 'text', value: 'Het ' },
      {
        type: 'element',
        tagName: 'abbr',
        properties: { dataTip: 'Openbaar vervoer', tabIndex: 0 },
        children: [{ type: 'text', value: 'OV' }],
      },
    ])
    expect(tree.children[1].children).toEqual([{ type: 'text', value: 'OV' }])
    expect(tree.children[3].children).toEqual([{ type: 'text', value: 'OV' }])
    expect(tree.children[2].children).toEqual([{ type: 'text', value: 'OV' }])
  })
})
