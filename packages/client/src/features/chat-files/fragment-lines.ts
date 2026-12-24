import { DIFF_ATTRIBUTE, DIFF_BANNER_ATTRIBUTE, DIFF_PARTS, FOLD_TOGGLE_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { subscribeMutations } from '@dsh-claude-style/engine/bus'
import { localClassName } from '@dsh-claude-style/engine/dom'

const BODY_ATTRIBUTE = 'data-dsh-claude-fragment-body'
const PATH_ATTRIBUTE = 'data-dsh-claude-fragment-path'
export const FRAGMENT_LINE_ATTRIBUTE = 'data-dsh-claude-fragment-line'

/** D3/D43: validate the whole card before hiding its repeated path. A gap and
 * a source line containing the same glyph differ only in their local class. */
function inspectFragment(card: Element) {
  const [banner, body] = card.children
  if (card.childNodes.length !== 2 || !(banner instanceof HTMLDivElement) || !banner.hasAttribute(DIFF_BANNER_ATTRIBUTE)
    || !(body instanceof HTMLDivElement) || !Array.from(body.classList, localClassName).includes(DIFF_PARTS.body)) return null
  const path = body.firstElementChild
  if (!path || body.childNodes.length !== body.childElementCount) return null

  const lines: [Element, string][] = []
  let offset: number | null = 0
  let folded = false
  for (const row of body.children) {
    const parts = Array.from(row.classList, localClassName)
    if (row instanceof HTMLButtonElement) {
      if (row === path || folded || !parts.includes(DIFF_PARTS.expand)) return null
      const hasTail = row.nextElementSibling !== null
      if (row.getAttribute(FOLD_TOGGLE_ATTRIBUTE) !== String(!hasTail)) return null
      if (hasTail) offset = null
      folded = true
      continue
    }
    if (!(row instanceof HTMLDivElement) || row.childElementCount || parts.length !== 2 || !parts.includes(DIFF_PARTS.line)) return null
    const kind = parts.find(part => part !== DIFF_PARTS.line)
    if (row === path && kind !== DIFF_PARTS.path) return null
    if (kind === DIFF_PARTS.path || kind === DIFF_PARTS.gap) {
      offset = 0
    } else if (kind === DIFF_PARTS.del || kind === DIFF_PARTS.add || kind === DIFF_PARTS.context) {
      // The hidden middle may contain another gap. Only a visible boundary
      // restores a known offset; the recorded fragments have no file origin.
      lines.push([row, offset === null ? '⋯' : String(++offset)])
    } else return null
  }
  return lines.length ? { body, path, lines } : null
}

/** D9/D40: DiffBlock owns its expansion state and replaces rows independently of the detail. */
export function markFragmentLines(root: HTMLElement): () => void {
  let marked: ReturnType<typeof inspectFragment> = null
  function clear() {
    if (!marked) return
    marked.body.removeAttribute(BODY_ATTRIBUTE)
    marked.path.removeAttribute(PATH_ATTRIBUTE)
    for (const [line] of marked.lines) line.removeAttribute(FRAGMENT_LINE_ATTRIBUTE)
    marked = null
  }
  function sync() {
    clear()
    const cards = root.querySelectorAll(`[${DIFF_ATTRIBUTE}]`)
    if (cards.length !== 1) return
    marked = inspectFragment(cards[0])
    if (!marked) return
    marked.body.setAttribute(BODY_ATTRIBUTE, '')
    marked.path.setAttribute(PATH_ATTRIBUTE, '')
    for (const [line, number] of marked.lines) line.setAttribute(FRAGMENT_LINE_ATTRIBUTE, number)
  }
  sync()
  const stop = subscribeMutations(root, {
    childList: true, subtree: true, beforePaint: true, attributes: true,
    attributeFilter: ['class', DIFF_ATTRIBUTE, DIFF_BANNER_ATTRIBUTE, FOLD_TOGGLE_ATTRIBUTE],
  }, sync)
  return () => {
    stop()
    clear()
  }
}
