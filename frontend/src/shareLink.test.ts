import { afterEach, describe, expect, it, vi } from 'vitest'
import { canShareLink, shareLink } from './shareLink'

// The tests run without a browser: stand in for the WebView's window and navigator.
function app(userAgent: string, postMessage = vi.fn()) {
  vi.stubGlobal('navigator', { userAgent })
  vi.stubGlobal('window', { HuizenjachtAndroid: { postMessage } })
  return postMessage
}

describe('shareLink', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks the app for its share menu in the WebView', async () => {
    const postMessage = app('Mozilla/5.0 wv HuizenjachtAndroid/0.42.0')
    expect(canShareLink()).toBe(true)
    await shareLink('Laan 1', 'https://h.example/gedeeld/abc')
    expect(postMessage).toHaveBeenCalledWith(
      'delen:{"title":"Laan 1","url":"https://h.example/gedeeld/abc"}',
    )
  })

  it('hides the button in an older app or a desktop browser', () => {
    app('Mozilla/5.0 wv HuizenjachtAndroid/0.41.1')
    expect(canShareLink()).toBe(false)
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 X11; Linux' })
    vi.stubGlobal('window', {})
    expect(canShareLink()).toBe(false)
  })
})
