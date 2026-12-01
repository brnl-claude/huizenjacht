import { describe, expect, it } from 'vitest'
import { documentKind } from './DocumentViewer'
import { clampZoom, stepZoom } from './PinchZoom'

describe('documentKind', () => {
  it('knows what the viewer can show', () => {
    expect(documentKind('Meetrapport.PDF')).toBe('pdf')
    expect(documentKind('plattegrond.jpeg')).toBe('image')
    expect(documentKind('notities.txt')).toBe('text')
    expect(documentKind('vragenlijst.docx')).toBe('other')
    // SVG only downloads: the server never serves it inline.
    expect(documentKind('tekening.svg')).toBe('other')
    expect(documentKind(undefined)).toBe('other')
  })
})

describe('zoom', () => {
  it('steps from wherever pinching left it', () => {
    expect(stepZoom(1, 1)).toBe(1.25)
    expect(stepZoom(1.37, 1)).toBe(1.5)
    expect(stepZoom(1.37, -1)).toBe(1.25)
    expect(stepZoom(4, 1)).toBe(4)
    expect(clampZoom(9)).toBe(4)
    expect(clampZoom(0.1)).toBe(1)
    expect(stepZoom(1, -1)).toBe(1)
  })
})
