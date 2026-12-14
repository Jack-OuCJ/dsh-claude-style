import { CHAT_CALL_TOOL_ATTRIBUTE, CHAT_FLOW_SELECTOR, CHAT_FLOW_SLOT_SELECTOR, CHAT_GROUP_PART_ATTRIBUTE, CHAT_GROUP_PART_REASONING, CHAT_RUNNING_HOLDING_ATTRIBUTE, CHAT_RUNNING_SELECTOR, CHAT_TURN_ATTRIBUTE, CONTEXT_RECALL_ICON_SELECTOR, DISCLOSURE_ROW_SELECTOR, ICON_ATTRIBUTE, PROCESS_BODY_SELECTOR, PROCESS_CONTENT_SELECTOR, PROCESS_GROUP_SELECTOR, PROGRAM_CALL_ATTRIBUTE, ROW_VARIANT_ATTRIBUTE, TURN_ERROR_SELECTOR, TURN_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { observeMarker, observeMatches, subscribeMutations } from '@dsh-claude-style/engine/bus'
import { findConversationSession, observeSession } from '@dsh-claude-style/engine/host'
import { PROCESS_ROWS_COLUMN, QUIET_ATTR } from '../../constants'
import { pageHidden, subscribePageHidden } from '../../core/page-visibility'
import { motionReduced, readPrefs, subscribePrefs } from '../../core/prefs'
import { CHAT_FILE_MERGE_ATTR, CHAT_FILE_MERGE_GONE } from '../../shared/file-tool'
import { motionMs } from '../../shared/motion'
import { artwork, copyIcon, playStrokes } from './strokes'

const SETTLE = motionMs('--dsh-claude-duration-move')
const ICON = 'data-dsh-claude-process-icon'
const SEAT = 'data-dsh-claude-process-seat'
const MOTION = 'data-dsh-claude-process-motion'
const VIEW = `[${ROW_VARIANT_ATTRIBUTE}], [${CHAT_CALL_TOOL_ATTRIBUTE}], [${PROGRAM_CALL_ATTRIBUTE}]`
const OPEN = `${DISCLOSURE_ROW_SELECTOR}[aria-expanded="true"], ${DISCLOSURE_ROW_SELECTOR} > button[aria-expanded="true"]`
const PRODUCT_ICON = `svg[${ICON_ATTRIBUTE}]`
const END = `${TURN_TAIL_SELECTOR}, ${TURN_ERROR_SELECTOR}`
const API = 'dsw-icon-api-outline-regular'
const TERMINAL = 'dsw-icon-terminal-outline-regular'

// Keep the host's hover transition and disclosure target. Only borrow the
// local <use> of a command row, never the shared sprite or program details (D3, D43).
function commandIcons() {
  const icons = observeMarker(`svg[${ICON_ATTRIBUTE}="${API}"]`, sync)
  // Per mounted row: release the reference when the host swaps the leading slot.
  const borrowed = new Set<Element>()
  function restore(use: Element) {
    if (use.parentElement?.getAttribute(ICON_ATTRIBUTE) === API && use.getAttribute('href') === `#${TERMINAL}`) {
      use.setAttribute('href', `#${API}`)
    }
    borrowed.delete(use)
  }
  function sync() {
    const candidates = icons.all()
    const available = candidates.length > 0 && artwork(TERMINAL)
    for (const use of borrowed) {
      if (!use.isConnected || use.parentElement?.getAttribute(ICON_ATTRIBUTE) !== API) restore(use)
    }
    for (const icon of candidates) {
      const use = icon.querySelector('use')
      if (!use) continue
      const row = icon.closest(DISCLOSURE_ROW_SELECTOR)
      if (available && row?.firstElementChild?.contains(icon) && row.closest(PROCESS_CONTENT_SELECTOR) && rowKind(row).operation === 'bash') {
        if (use.getAttribute('href') !== `#${API}`) continue
        use.setAttribute('href', `#${TERMINAL}`)
        borrowed.add(use)
      } else if (borrowed.has(use)) restore(use)
    }
  }
  sync()
  return { sync, release() { icons.release(); borrowed.forEach(restore) } }
}

function rowKind(row: Element) {
  const view = row.closest(VIEW)
  const variant = view?.getAttribute(ROW_VARIANT_ATTRIBUTE) ?? ''
  return { variant, operation: view?.getAttribute(CHAT_CALL_TOOL_ATTRIBUTE) ?? variant }
}

// ChatFlow places the status after the running turn. Every turn/end emits
// a tail, even on cancellation. Stop there while the next input is pending;
// a hidden, scrolled-out or folded latest group never promotes history (D3).
function latestDisclosure(status: Element) {
  let turn: string | null = null
  for (let block = status.previousElementSibling; block; block = block.previousElementSibling) {
    if (block.matches(END)) break
    const id = block.getAttribute(CHAT_TURN_ATTRIBUTE)
    if (id === null) continue
    turn ??= id
    if (turn !== id) break
    if (!block.matches(PROCESS_GROUP_SELECTOR)) continue
    const content = block.querySelector(PROCESS_CONTENT_SELECTOR)
    if (!content) return null
    for (let item = content.lastElementChild; item; item = item.previousElementSibling) {
      if (item.getAttribute(CHAT_FILE_MERGE_ATTR) === CHAT_FILE_MERGE_GONE) continue
      // A reasoning item can contain multiple thoughts. A program's expanded
      // subcalls belong to its details, not to the group's sequence of rows.
      if (item.getAttribute(CHAT_GROUP_PART_ATTRIBUTE) === CHAT_GROUP_PART_REASONING) {
        const thoughts = item.querySelectorAll(DISCLOSURE_ROW_SELECTOR)
        if (thoughts.length) return thoughts[thoughts.length - 1]
      } else {
        const disclosure = item.querySelector(DISCLOSURE_ROW_SELECTOR)
        if (disclosure) return disclosure
      }
    }
  }
  return null
}

// A row with its own panel action delegates disclosure to its leading button (D3).
function isOpen(disclosure: Element) {
  return disclosure.ariaExpanded === 'true' || disclosure.firstElementChild?.ariaExpanded === 'true'
}

// An already-open DisclosureRow mounts only its chevron. The dedicated
// command card publishes a variant but no tool name (D3, DSH 0.3.0-rc.1).
function openGlyph(operation: string, variant: string) {
  switch (operation) {
    case 'web_search': return 'globe'
    case 'web_fetch': return 'browse'
    case 'todo_write': return 'checklist'
    case 'ask_user_question': return 'question'
    case 'bash': case 'job_output': return 'terminal'
    case 'subagent': case 'send_message': case 'list_agents': case 'interrupt_agent': return 'agents'
  }
  switch (variant) {
    case 'think': case 'search': return variant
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
  return leading.querySelector(CONTEXT_RECALL_ICON_SELECTOR) ? 'dsw-icon-queue-outline-regular' : null
}

type Row = {
  leading: Element
  iconId: string
  operation: string
  svg: SVGSVGElement
  loops: Animation[]
  visible: boolean
  timer: number
}

export function install() {
  // Per row (D40): only the latest row, settling rows and open disclosures hold a copy.
  const rows = new Map<Element, Row>()
  const remembered = new WeakMap<Element, string>()
  const commands = commandIcons()
  const running = observeMarker(`${CHAT_RUNNING_SELECTOR}:not([${CHAT_RUNNING_HOLDING_ATTRIBUTE}])`, sync)
  const opened = observeMarker(OPEN, sync)
  // More reasoning blocks can mount inside an existing flow item (D3).
  const disclosures = observeMatches(DISCLOSURE_ROW_SELECTOR, sync)
  const visibility = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const row = rows.get(entry.target)
      if (row) row.visible = entry.isIntersecting
    }
    balance()
  })

  function balance() {
    for (const [disclosure, row] of rows) {
      if (!row.loops.length) continue
      const paused = row.timer !== 0 || !row.visible || pageHidden() || !!disclosure.closest('[hidden]')
      for (const loop of row.loops) {
        if (paused && loop.playState === 'running') loop.pause()
        if (!paused && loop.playState === 'paused') loop.play()
      }
    }
  }

  function clear(disclosure: Element, row: Row) {
    window.clearTimeout(row.timer)
    for (const loop of row.loops) loop.cancel()
    row.svg.remove()
    row.leading.removeAttribute(SEAT)
    visibility.unobserve(disclosure)
    rows.delete(disclosure)
  }

  function update(disclosure: Element, animate: boolean) {
    const leading = disclosure.firstElementChild
    if (!leading) return
    const { variant, operation } = rowKind(disclosure)
    const icon = productIcon(leading)
    const native = operation === 'bash' && icon === API && artwork(TERMINAL) ? TERMINAL : icon
    if (native) remembered.set(disclosure, native)
    const glyph = openGlyph(operation, variant)
    const fallback = isOpen(disclosure) && glyph ? `dsw-icon-${glyph}-outline-regular` : null
    // An open button in flat mode has no trailing arrow; its native chevron is the toggle.
    const flatButton = leading.ariaExpanded === 'true' && readPrefs().processRows !== PROCESS_ROWS_COLUMN
    const id = flatButton ? null : native ?? fallback ?? remembered.get(disclosure)
    const previous = rows.get(disclosure)
    if (previous) {
      if (previous.leading === leading && previous.iconId === id && previous.operation === operation
        && animate === (previous.loops.length > 0) && previous.svg.parentElement === leading) {
        if (animate && previous.timer) {
          window.clearTimeout(previous.timer)
          previous.timer = 0
          previous.svg.setAttribute(ICON, 'full')
        }
        return
      }
      clear(disclosure, previous)
    }
    const art = id ? artwork(id) : null
    if (!art) return
    const svg = copyIcon(art.symbol, animate && !!art.name)
    svg.setAttribute(ICON, animate ? 'full' : 'still')
    svg.setAttribute(QUIET_ATTR, '')
    leading.setAttribute(SEAT, '')
    leading.append(svg)
    const loops = animate ? playStrokes(svg, art.name, operation) : []
    rows.set(disclosure, { leading, iconId: art.symbol.id, svg, operation, loops, visible: true, timer: 0 })
    if (animate) visibility.observe(disclosure)
  }

  function sync() {
    const { processRows, chatAnimations } = readPrefs()
    const enabled = chatAnimations && !motionReduced()
    document.body.toggleAttribute(MOTION, chatAnimations)
    const session = enabled ? findConversationSession() : null
    const status = session && running.all().find(node => session.contains(node))
    const latest = status && latestDisclosure(status)
    const column = processRows === PROCESS_ROWS_COLUMN
    for (const [disclosure, row] of rows) {
      if (!disclosure.isConnected || disclosure.firstElementChild !== row.leading || (!enabled && row.loops.length)) {
        clear(disclosure, row)
      } else if (disclosure !== latest && row.loops.length && !row.timer) {
        // Hold the current stroke while the shared envelope returns it to rest.
        row.svg.setAttribute(ICON, 'still')
        row.timer = window.setTimeout(() => {
          clear(disclosure, row)
          if (disclosure.isConnected && isOpen(disclosure)) sync()
        }, SETTLE)
      } else if (!row.loops.length && !(column && isOpen(disclosure))) {
        clear(disclosure, row)
      }
    }
    if (latest) update(latest, true)
    if (column) {
      for (const toggle of opened.all()) {
        const disclosure = toggle.closest(DISCLOSURE_ROW_SELECTOR)
        if (!disclosure || disclosure === latest || rows.get(disclosure)?.timer || !disclosure.closest(PROCESS_CONTENT_SELECTOR)) continue
        update(disclosure, false)
      }
    }
    balance()
  }

  // Only changes to the flow, membership or leading slot affect selection.
  // Streaming prose and tool output never need a transcript scan (D40).
  const stopChildren = subscribeMutations(document.body, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: [ICON_ATTRIBUTE, CHAT_CALL_TOOL_ATTRIBUTE, ROW_VARIANT_ATTRIBUTE, CHAT_TURN_ATTRIBUTE, CHAT_FILE_MERGE_ATTR, 'hidden'],
  }, records => {
    let changed = false
    let commandChanged = false
    for (const { target, removedNodes, attributeName } of records) {
      if (!(target instanceof Element)) continue
      if (attributeName === CHAT_CALL_TOOL_ATTRIBUTE || attributeName === ROW_VARIANT_ATTRIBUTE || target.getAttribute(ICON_ATTRIBUTE) === API) commandChanged = true
      if (attributeName !== null) {
        if (attributeName === 'hidden' ? target.matches(PROCESS_BODY_SELECTOR)
          : attributeName === CHAT_TURN_ATTRIBUTE || target.closest(PROCESS_CONTENT_SELECTOR)) changed = true
        continue
      }
      if (target.matches(`${CHAT_FLOW_SLOT_SELECTOR}, ${CHAT_FLOW_SELECTOR}, ${PROCESS_CONTENT_SELECTOR}, ${DISCLOSURE_ROW_SELECTOR}`)) {
        changed = true
        continue
      }
      if (target.localName !== 'span' && target.localName !== 'button') continue
      const disclosure = target.closest(DISCLOSURE_ROW_SELECTOR)
      if (!disclosure?.firstElementChild?.contains(target)) continue
      if (isOpen(disclosure)) {
        for (const removed of removedNodes) {
          if (!(removed instanceof Element) || removed.hasAttribute(ICON)) continue
          const id = productIcon(removed)
          if (id) remembered.set(disclosure, id)
        }
      }
      changed = true
    }
    if (commandChanged) commands.sync()
    if (changed) sync()
  })
  const stopSession = observeSession(sync)
  const stopPrefs = subscribePrefs(sync)
  const stopVisibility = subscribePageHidden(balance)
  sync()
  return () => {
    document.body.removeAttribute(MOTION)
    stopVisibility()
    stopPrefs()
    stopSession()
    stopChildren()
    commands.release()
    disclosures.release()
    opened.release()
    running.release()
    visibility.disconnect()
    for (const [disclosure, row] of rows) clear(disclosure, row)
  }
}
