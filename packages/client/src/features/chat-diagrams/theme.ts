import { DARK_THEME_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { observeSize, subscribeMutations } from '@dsh-claude-style/engine/bus'
import { subscribePrefs } from '../../core/prefs'
import type { DiagramRequest } from './protocol'

type Layout = Pick<DiagramRequest, 'colors' | 'compact'>

// Adapted from beex-labs/dsh-smart-ui 8c4f1d5, client.js readColors (MIT).
// Mermaid needs resolved colours, including for translucent dark outlines and
// user palettes expressed in colour spaces its theme parser doesn't read.
function readColors(element: HTMLElement): Layout['colors'] {
  const style = getComputedStyle(element)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const pixel = canvas.getContext('2d', { willReadFrequently: true })!
  const token = (key: string) => style.getPropertyValue(key).trim()
  function color(key: string) {
    pixel.fillStyle = token('--dsw-alias-bg-base')
    pixel.fillRect(0, 0, 1, 1)
    pixel.fillStyle = token(key)
    pixel.fillRect(0, 0, 1, 1)
    const rgb = pixel.getImageData(0, 0, 1, 1).data.slice(0, 3)
    return '#' + Array.from(rgb, channel => channel.toString(16).padStart(2, '0')).join('')
  }
  return {
    background: color('--dsw-alias-bg-layer-1'),
    layer: color('--dsw-alias-bg-layer-2'),
    label: color('--dsw-alias-label-primary'),
    muted: color('--dsw-alias-label-secondary'),
    border: color('--dsw-alias-border-l2'),
    accent: color('--dsw-alias-brand-primary'),
    unread: color('--dsh-claude-status-unread'),
    // The unrendered fence still inherits the answer's prose font.
    fontFamily: token('--dsw-font-family') || style.fontFamily,
    fontSize: Math.max(12, parseFloat(token('--dsh-content-font-size')) || 14),
  }
}

export function observeLayout(element: HTMLElement, apply: (layout: Layout) => void) {
  let last = ''
  let compact = element.clientWidth < 480
  function sync() {
    const layout = { colors: readColors(element), compact }
    const key = JSON.stringify(layout)
    if (key === last) return
    last = key
    apply(layout)
  }
  sync()
  const stopSize = observeSize(element, () => {
    const next = element.clientWidth < 480
    if (next === compact) return
    compact = next
    sync()
  })
  const stopTheme = subscribeMutations(document.body, { attributes: true, attributeFilter: [DARK_THEME_ATTRIBUTE, 'style'] }, sync)
  const stopPrefs = subscribePrefs(sync)
  return () => {
    stopSize()
    stopTheme()
    stopPrefs()
  }
}
