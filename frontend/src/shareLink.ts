import { bridge, inWebView } from './upsideDown'

/**
 * Android's share menu for a link. Chrome (also the app as Trusted Web Activity) has
 * navigator.share; the app's own WebView has none, so there the app opens the menu when the
 * page sends it "delen:" + {title, url} (WebViewActivity.share, app 0.42.0 and later).
 */
export function canShareLink(): boolean {
  return 'share' in navigator || webViewCanShare()
}

function webViewCanShare(): boolean {
  const version = /HuizenjachtAndroid\/(\d+)\.(\d+)\./.exec(navigator.userAgent)
  if (!inWebView() || !bridge() || !version) return false
  const [major, minor] = [Number(version[1]), Number(version[2])]
  return major > 0 || minor >= 42
}

export function shareLink(title: string, url: string): Promise<void> {
  if ('share' in navigator) return navigator.share({ title, url })
  bridge()?.postMessage(`delen:${JSON.stringify({ title, url })}`)
  return Promise.resolve()
}
