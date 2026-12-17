import { DEPLOY_ROOT, assetUrlUnder } from '@dsh-claude-style/contracts/routes'
import { MASCOT_KNITGIRL } from '../../constants'

/**
 * A mascot's sheets, as the addresses the sprite paints from.
 *
 * Each sheet is served by the host half under the assets route and named after
 * its own content, so the browser fetches a sheet once and caches it for good.
 * Nothing is converted here: the first time an animation is wanted its image
 * is decoded ahead of the frame that paints it, and a sheet that does not
 * arrive leaves its animation out and says so once — the host half serves the
 * sheets, so a host that predates the plugin's build answers 404.
 *
 * @param urls - sheet key → its address on the route.
 * @param name - the character's name, for the one warning a failed sheet prints.
 * @param onReady - `onReady(key)`: a sheet became playable; the caller reads the
 *     state again and plays what it asks for.
 * @param onFailure - wake a player waiting for a sheet at a resting frame.
 */
export function createRoutedSheets(urls: Record<string, string>, name: string, onReady: (key: string) => void, onFailure?: () => void) {
  // A cached URL does not guarantee a decoded bitmap on a later visit. Keep
  // the actual image through handoff and reuse it for successive taps.
  const sheets = new Map<string, 'loading' | 'ready' | 'failed' | HTMLImageElement>()
  /** False once disposed: a load landing after the character left is dropped. */
  let alive = true
  // The build bakes origin-root addresses; resolve them against the page's deployment
  // root so a prefix-stripping proxy reaches the assets route under the mount (D73).
  const addresses = Object.fromEntries(Object.entries(urls).map(([key, address]) => [key, assetUrlUnder(address, DEPLOY_ROOT)]))

  /**
   * Whether a sheet is ready to paint, starting its load the first time.
   * @param key - the animation.
   */
  function ready(key: string) {
    const known = sheets.get(key)
    if (known !== undefined) return known === 'ready' || known instanceof HTMLImageElement
    const address = addresses[key]
    // The table and the sheets are one list; a name outside it is a bug here.
    if (address === undefined) throw new Error(`dsh-claude-style: no ${name} sheet for "${key}"`)
    sheets.set(key, 'loading')
    const image = new Image()
    image.alt = ''
    image.draggable = false
    if (name === MASCOT_KNITGIRL) image.decoding = 'sync'
    image.src = address
    const settle = (ok: boolean) => {
      if (sheets.get(key) !== 'loading') return
      sheets.set(key, !ok ? 'failed' : name === MASCOT_KNITGIRL ? image : 'ready')
      if (alive) {
        if (ok) onReady(key)
        else onFailure?.()
      }
      if (!ok) console.warn(`[dsh-claude-style] ${name}'s "${key}" sheet did not load from ${address}; the host half serves it, so restart the host after an update.`)
    }
    image.decode().then(() => settle(true), () => settle(false))
    return false
  }

  function failed(key: string) {
    return sheets.get(key) === 'failed'
  }

  function forgetFailure(key: string) {
    if (failed(key)) sheets.delete(key)
  }

  function url(key: string) {
    return addresses[key]
  }

  function showDecoded(strip: HTMLElement, key: string) {
    const image = sheets.get(key)
    if (!(image instanceof HTMLImageElement)) throw new Error(`dsh-claude-style: missing decoded ${name} sheet for "${key}"`)
    if (strip.firstElementChild !== image) strip.replaceChildren(image)
    // Both cheeks must be ready at contact: a complete tap burst can arrive
    // in one task. The strip owns the active atlas; release unused preloads.
    for (const [candidate, value] of sheets) {
      if (!(value instanceof HTMLImageElement) || candidate === 'poke-left' || candidate === 'poke-right') continue
      if (candidate !== key && (candidate.startsWith('drag') || candidate === 'tickle') && key !== 'idle') continue
      sheets.delete(candidate)
    }
  }

  function dispose() {
    alive = false
    sheets.clear()
  }

  return { ready, failed, forgetFailure, url, showDecoded, dispose }
}

/**
 * A routed character's `createSheets` in one place: both Deepy and Whalegirl
 * paint the same shared `--dsh-claude-mascot-sheet` and differ only in their
 * addresses and the name a failed load mentions.
 *
 * @param urls - sheet key → its address on the route.
 * @param name - the character's name, for the failed-load warning.
 */
export function createRoutedSheetAdapter(urls: Record<string, string>, name: string) {
  return (onReady: () => void, onFailure?: () => void) => {
    const sheets = createRoutedSheets(urls, name, onReady, onFailure)
    return {
      ready: sheets.ready,
      failed: sheets.failed,
      forgetFailure: sheets.forgetFailure,
      paint(style: CSSStyleDeclaration, key: string, strip: HTMLElement) {
        if (name === MASCOT_KNITGIRL) return sheets.showDecoded(strip, key)
        style.setProperty('--dsh-claude-mascot-sheet', `url("${sheets.url(key)}")`)
      },
      dispose: sheets.dispose,
    }
  }
}
