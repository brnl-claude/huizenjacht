import { afterEach, describe, expect, it, vi } from 'vitest'
import { canShareLink, shareLink } from './shareLink'

const ua = (value: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value)

describe('shareLink', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    delete (window as unknown as { HuizenjachtAndroid?: unknown }).HuizenjachtAndroid
  })

  it('asks the app for its share menu in the WebView', async () => {
    const postMessage = vi.fn()
    ;(window as unknown as { HuizenjachtAndroid: unknown }).HuizenjachtAndroid = { postMessage }
    ua('Mozilla/5.0 wv HuizenjachtAndroid/0.42.0')
    expect(canShareLink()).toBe(true)
    await shareLink('Laan 1', 'https://h.example/gedeeld/abc')
    expect(postMessage).toHaveBeenCalledWith(
      'delen:{"title":"Laan 1","url":"https://h.example/gedeeld/abc"}',
    )
  })

  it('hides the button in an older app or a desktop browser', () => {
    ;(window as unknown as { HuizenjachtAndroid: unknown }).HuizenjachtAndroid = { postMessage() {} }
    ua('Mozilla/5.0 wv HuizenjachtAndroid/0.41.1')
    expect(canShareLink()).toBe(false)
    ua('Mozilla/5.0 X11; Linux')
    expect(canShareLink()).toBe(false)
  })
})
