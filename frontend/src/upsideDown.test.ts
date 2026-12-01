import { describe, expect, it } from 'vitest'
import { relaunchUrl } from './upsideDown'

describe('upside down in the Android app', () => {
  it('asks the app to open the same page again, turned or not', () => {
    expect(relaunchUrl(true, '#/huis/laan-1/checklist')).toBe(
      'huizenjacht://draai?aan=1&pagina=%23%2Fhuis%2Flaan-1%2Fchecklist',
    )
    expect(relaunchUrl(false, '#/')).toBe('huizenjacht://draai?aan=0&pagina=%23%2F')
  })

  it('leaves out anything that is not a page of the app', () => {
    expect(relaunchUrl(true, '')).toBe('huizenjacht://draai?aan=1')
    expect(relaunchUrl(true, '#/huis/a?x=<b>')).toBe('huizenjacht://draai?aan=1')
  })
})
