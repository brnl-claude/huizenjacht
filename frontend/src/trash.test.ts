import { describe, expect, it } from 'vitest'
import { keptText } from './Trash'
import type { HouseRecord } from './house'

const base: HouseRecord = {
  id: 'laan-1',
  source: 'manual',
  sourcePath: null,
  report: {},
  reportBody: '',
  mine: {},
  createdAt: '2026-12-01T10:00:00+00:00',
  updatedAt: '2026-12-01T10:00:00+00:00',
}

describe('keptText', () => {
  it('says when nothing would be lost', () => {
    expect(keptText(base)).toBe('Nog niets ingevuld')
  })
  it('names what removing for good throws away', () => {
    const record = {
      ...base,
      mine: { personen: { lokaal: { cijfer: 7 } } },
      media: [{}, {}, {}],
      listing: { hasPage: true },
    } as unknown as HouseRecord
    expect(keptText(record)).toBe("Met eigen beoordeling, 3 foto's en memo's en advertentie")
  })
})
