import { CHAT_CALL_TOOL_ATTRIBUTE, DISCLOSURE_ROW_SELECTOR, ICON_ATTRIBUTE, PROCESS_CONTENT_SELECTOR, PROGRAM_CALL_ATTRIBUTE, ROW_PHASE_ATTRIBUTE, ROW_VARIANT_ATTRIBUTE, RUNNING_STATE } from '@dsh-claude-style/contracts/dom'
import { observeMarker, subscribeMutations } from '@dsh-claude-style/engine/bus'
import { setAttributeIfChanged } from '@dsh-claude-style/engine/dom'
import { PROCESS_ROWS_COLUMN, QUIET_ATTR } from '../../constants'
import { pageHidden, subscribePageHidden } from '../../core/page-visibility'
import { motionReduced, readPrefs, subscribePrefs } from '../../core/prefs'
import { motionMs } from '../../shared/motion'
import { artwork, copyIcon, playStrokes } from './strokes'

const START = motionMs('--dsh-claude-duration-process-delay')
const SETTLE = motionMs('--dsh-claude-duration-move')
const ICON = 'data-dsh-claude-process-icon'
const SEAT = 'data-dsh-claude-process-seat'
const MOTION = 'data-dsh-claude-process-motion'
const VIEW = `[${ROW_VARIANT_ATTRIBUTE}], [${CHAT_CALL_TOOL_ATTRIBUTE}], [${PROGRAM_CALL_ATTRIBUTE}]`
const OPEN = `${DISCLOSURE_ROW_SELECTOR}[aria-expanded="true"]`
const RUNNING = `[${ROW_PHASE_ATTRIBUTE}="${RUNNING_STATE}"]`
const PRODUCT_ICON = `svg[${ICON_ATTRIBUTE}]`

// An already-open DisclosureRow mounts only its chevron. The dedicated
// command card publishes a variant but no tool name (D3, DSH 0.3.0-rc.1).
function openGlyph(operation: string, variant: string) {
  switch (operation) {
    case 'web_search': return 'globe'
    case 'web_fetch': return 'browse'
    case 'todo_write': return 'checklist'
    case 'job_output': return 'terminal'
    case 'subagent': case 'send_message': case 'list_agents': case 'interrupt_agent': return 'agents'
  }
  switch (variant) {
    case 'think': case 'search': return variant
    case 'bash': return 'api'
    case 'read': return 'browse'
    case 'write': case 'edit': return 'edit'
    default: return null
  }
}

function productIcon(leading: Element) {
  const icons = leading.matches(PRODUCT_ICON) ? [leading] : leading.querySelectorAll(PRODUCT_ICON)
  // A file operation swap contains both the outgoing and incoming icon.
  for (let i = icons.length - 1; i >= 0; i--) {
    const id = icons[i].getAttribute(ICON_ATTRIBUTE)
    if (id && !id.startsWith('dsw-icon-chevron-')) return id
  }
  return null
}

type Row = {
  view: Element
  leading: Element
  art: NonNullable<ReturnType<typeof artwork>>
  operation: string
  svg: SVGSVGElement
  loops: Animation[]
  visible: boolean
  state: 'waiting' | 'live' | 'settling' | 'still'
  breathing: boolean
  timer: number
}

export function install() {
  // Per row (D40): only running, settling and open disclosures hold a copy.
  const rows = new Map<Element, Row>()
  const remembered = new WeakMap<Element, string>()
  const candidates = observeMarker(`${RUNNING}, ${OPEN}`, sync)
  const visibility = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const row = rows.get(entry.target)
      if (row) row.visible = entry.isIntersecting
    }
    balance()
  })

  function show(row: Row) {
    if (row.svg.parentElement === row.leading) return
    row.leading.setAttribute(SEAT, '')
    row.leading.append(row.svg)
  }

  function balance() {
    // Insertion order keeps the oldest visible call primary across renders.
    const active: Row[] = []
    for (const row of rows.values()) {
      if (!row.visible || pageHidden()) {
        for (const loop of row.loops) if (loop.playState === 'running') loop.pause()
      } else if (row.state === 'live') {
        for (const loop of row.loops) if (loop.playState === 'paused') loop.play()
        active.push(row)
      }
    }
    active.forEach((row, index) => {
      if (!row.art.name) return
      show(row)
      const breathe = active.length >= 4 && index !== 0
      if (row.loops.length === 0 || row.breathing !== breathe) {
        for (const loop of row.loops) loop.cancel()
        row.breathing = breathe
        // Stagger from the primary's current position: a later call may
        // itself arrive a third of a cycle after the first one.
        const primary = active[0].loops[0]?.effect?.getComputedTiming().progress ?? 0
        const phase = (primary + index / Math.max(active.length, 3)) % 1
        row.loops = playStrokes(row.svg, row.art.name, row.operation, phase, breathe)
      }
      setAttributeIfChanged(row.svg, ICON, active.length === 2 || active.length === 3 ? 'soft' : 'full')
    })
  }

  function clear(disclosure: Element, row: Row) {
    window.clearTimeout(row.timer)
    for (const loop of row.loops) loop.cancel()
    row.svg.remove()
    row.leading.removeAttribute(SEAT)
    visibility.unobserve(disclosure)
    rows.delete(disclosure)
  }

  function update(disclosure: Element, view: Element, animate: boolean, keepOpen: boolean) {
    const leading = disclosure.firstElementChild
    if (!leading) return
    const variant = view.getAttribute(ROW_VARIANT_ATTRIBUTE) ?? ''
    const operation = view.getAttribute(CHAT_CALL_TOOL_ATTRIBUTE) ?? variant
    const native = productIcon(leading)
    if (native) remembered.set(disclosure, native)
    const glyph = openGlyph(operation, variant)
    const fallback = disclosure.matches(OPEN) && glyph ? `dsw-icon-${glyph}-outline-regular` : null
    const id = native ?? fallback ?? remembered.get(disclosure)
    const art = id ? artwork(id) : null
    const running = animate && !!art?.name
    const previous = rows.get(disclosure)
    if (previous) {
      const same = previous.leading === leading && previous.art.symbol === art?.symbol && previous.operation === operation
      if (same && running === (previous.state === 'waiting' || previous.state === 'live')) {
        if (keepOpen) show(previous)
        return
      }
      clear(disclosure, previous)
    }
    if (!art || (!running && !keepOpen)) return
    const svg = copyIcon(art.symbol, running)
    svg.setAttribute(ICON, 'still')
    svg.setAttribute(QUIET_ATTR, '')
    const row: Row = { view, leading, art, svg, operation, loops: [], visible: false, state: running ? 'waiting' : 'still', breathing: false, timer: 0 }
    rows.set(disclosure, row)
    if (keepOpen) show(row)
    if (!running) return
    visibility.observe(disclosure)
    row.timer = window.setTimeout(() => {
      if (!disclosure.isConnected || !view.matches(RUNNING) || motionReduced()) return
      row.state = 'live'
      balance()
    }, START + 1)
  }

  function sync() {
    const { processRows, chatAnimations } = readPrefs()
    const column = processRows === PROCESS_ROWS_COLUMN
    const reduced = motionReduced() || !chatAnimations
    document.body.toggleAttribute(MOTION, chatAnimations)
    for (const [disclosure, row] of rows) {
      if (!disclosure.isConnected || disclosure.firstElementChild !== row.leading || (reduced && row.state !== 'still')) {
        clear(disclosure, row)
      } else if (row.state === 'live' && !row.view.matches(RUNNING) && row.loops.length) {
        row.state = 'settling'
        row.svg.setAttribute(ICON, 'still')
        row.timer = window.setTimeout(() => {
          clear(disclosure, row)
          if (disclosure.matches(OPEN)) sync()
        }, SETTLE)
      }
    }
    // Per batch (D40): a running view and its open disclosure can both match.
    const current = new Set<Element>()
    for (const candidate of candidates.all()) {
      const open = candidate.matches(OPEN)
      if (!candidate.closest(PROCESS_CONTENT_SELECTOR) || (!open && !candidate.matches(VIEW))) continue
      const disclosure = open ? candidate : candidate.querySelector(DISCLOSURE_ROW_SELECTOR)
      if (!disclosure || current.has(disclosure)) continue
      const view = open ? candidate.closest(VIEW) ?? candidate : candidate
      const running = !reduced && view.matches(RUNNING)
      const keepOpen = column && disclosure.matches(OPEN)
      if (!running && !keepOpen) continue
      current.add(disclosure)
      if (running || rows.get(disclosure)?.state !== 'settling') update(disclosure, view, running, keepOpen)
    }
    for (const [disclosure, row] of rows) {
      if (!current.has(disclosure) && row.state !== 'settling') clear(disclosure, row)
    }
    balance()
  }

  // DisclosureRow swaps its children on open; a program header can also
  // change its activity glyph while the outer call remains running (D3).
  const stopChildren = subscribeMutations(document.body, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: [ICON_ATTRIBUTE, CHAT_CALL_TOOL_ATTRIBUTE, ROW_VARIANT_ATTRIBUTE],
  }, records => {
    let changed = false
    for (const { target, removedNodes, attributeName } of records) {
      if (!(target instanceof Element)) continue
      if (attributeName !== null) {
        if (target.closest(PROCESS_CONTENT_SELECTOR)) changed = true
        continue
      }
      if (target.localName !== 'span' && target.localName !== 'button') continue
      const disclosure = target.closest(DISCLOSURE_ROW_SELECTOR)
      if (!disclosure?.firstElementChild?.contains(target)) continue
      if (disclosure.matches(OPEN)) {
        for (const removed of removedNodes) {
          if (!(removed instanceof Element) || removed.hasAttribute(ICON)) continue
          const id = productIcon(removed)
          if (id) remembered.set(disclosure, id)
        }
      }
      changed = true
    }
    if (changed) sync()
  })
  const stopPrefs = subscribePrefs(sync)
  const stopVisibility = subscribePageHidden(balance)
  sync()
  return () => {
    document.body.removeAttribute(MOTION)
    stopVisibility()
    stopPrefs()
    stopChildren()
    candidates.release()
    visibility.disconnect()
    for (const [disclosure, row] of rows) clear(disclosure, row)
  }
}
