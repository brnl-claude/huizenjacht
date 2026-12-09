/**
 * Upside down (180 degrees) in the Android app, for phones whose auto-rotate stops at 0, 90
 * and 270 degrees. The button next to search turns it on and off.
 *
 * Only the Android app can do this: a web page may lock the screen's orientation only in
 * full screen, and turning the page itself with CSS would leave the keyboard upside down. The
 * app opens the page as /?android=draai&draai=1 (android/.../UpsideDown.java), which says it
 * can and whether it is on now; the app remembers it on this device.
 *
 * - In the app's WebView a message turns the app at once.
 * - In Chrome the app opens Huizenjacht again, turned, on the same page:
 *   huizenjacht://draai?aan=1&pagina=%23%2Fhuis%2F12.
 */

const KEY = 'hj.upsideDown'
const FUNDA_KEY = 'hj.fundaBrowser'

/** Whether this is the Android app with its own Funda browser (FundaActivity, 0.36.0). */
export function hasFundaBrowser(): boolean {
  try {
    return sessionStorage.getItem(FUNDA_KEY) === '1'
  } catch {
    return false
  }
}

type State = { on: boolean }

type AndroidBridge = { postMessage(message: string): void }

export function bridge(): AndroidBridge | undefined {
  return (window as unknown as { HuizenjachtAndroid?: AndroidBridge }).HuizenjachtAndroid
}

export function inWebView(): boolean {
  return /HuizenjachtAndroid\//.test(navigator.userAgent)
}

/**
 * Reads what the app put in the address when it opened the page, keeps it for this window and
 * takes it out of the address. Call once before the app renders.
 */
export function readAppLaunch(): void {
  const params = new URLSearchParams(location.search)
  if (params.get('android') !== 'draai') return
  save({ on: params.get('draai') === '1' })
  try {
    if (params.get('funda') === '1') sessionStorage.setItem(FUNDA_KEY, '1')
  } catch {
    // no storage: no Funda button
  }
  params.delete('android')
  params.delete('draai')
  params.delete('funda')
  const query = params.toString()
  history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`)
}

/** Whether the button shows, and whether it is on; null where the app can't turn. */
export function upsideDownState(): State | null {
  let state: State | null = null
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw) state = { on: (JSON.parse(raw) as State).on === true }
  } catch {
    return null
  }
  // The WebView talks to the app with messages; old Android versions have none.
  if (state && inWebView() && !bridge()) return null
  return state
}

function save(state: State): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // The button stays hidden.
  }
}

/** The address that has the Android app open Huizenjacht again, turned or not. */
export function relaunchUrl(on: boolean, hash: string): string {
  const page = /^#\/[\w/%.~-]*$/.test(hash) ? `&pagina=${encodeURIComponent(hash)}` : ''
  return `huizenjacht://draai?aan=${on ? 1 : 0}${page}`
}

export function setUpsideDown(on: boolean): void {
  save({ on })
  const app = bridge()
  if (inWebView() && app) {
    app.postMessage(on ? 'draai-aan' : 'draai-uit')
    return
  }
  location.href = relaunchUrl(on, location.hash)
}
