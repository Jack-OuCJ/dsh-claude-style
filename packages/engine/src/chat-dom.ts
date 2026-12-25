import { CHAT_FLOW_SELECTOR, CONVERSATION_SCROLL_SELECTOR, FOLLOWING_TAIL_SELECTOR, FLOW_KIND_ATTRIBUTE, MESSAGE_BUBBLE_SELECTOR, PENDING_STEERING_SELECTOR, STEERING_ROW_KIND, SUBMISSION_ECHO_SELECTOR, USER_ROW_KIND } from '@dsh-claude-style/contracts/dom'
import { resolveColour } from './colour'
import { findConversationScroller, findConversationSession, inCurrentConversation, registerSeatReset } from './host-seats'

/** Chat DOM helpers over host-owned literals (D3); skin-owned marks remain with their features. */
/** The keys that scroll the viewport; the same set the host reads. */
export const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])

/** A retained inactive view can precede the active scroller in DOM order (D91). */
export function conversationScroller() {
  const first = findConversationScroller()
  if (!first || inCurrentConversation(first)) return first
  const owner = findConversationSession()
  if (owner?.matches(CONVERSATION_SCROLL_SELECTOR)) return owner
  return owner?.querySelector<HTMLElement>(CONVERSATION_SCROLL_SELECTOR) ?? null
}

export function followingScroller(flow: HTMLElement) {
  return flow.closest(FOLLOWING_TAIL_SELECTOR) ? flow.closest(CONVERSATION_SCROLL_SELECTOR) : null
}

export function tailGap(scroller: Element) {
  return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
}

export function sessionColumn(owner: Element) {
  return owner.querySelector<HTMLElement>(CHAT_FLOW_SELECTOR)
}

/** Cache the column for stream frames; session replacement and teardown release it immediately. */
const columnCache = {
  element: null as HTMLElement | null,
  reset() { this.element = null },
}
registerSeatReset(columnCache)

export function conversationColumn() {
  const cached = columnCache.element
  if (cached?.isConnected && inCurrentConversation(cached)) return cached
  const owner = findConversationSession()
  const column = owner ? sessionColumn(owner) : document.querySelector<HTMLElement>(CHAT_FLOW_SELECTOR)
  columnCache.element = column && inCurrentConversation(column) ? column : null
  return columnCache.element
}

/**
 * Detect the classic scrollbar by event target and `clientWidth` geometry.
 * Overlay scrollbars occupy no strip and therefore return false.
 */
export function isScrollbarStrip(container: Element, event: PointerEvent, target: EventTarget | null) {
  if (target !== container) return false
  const box = container.getBoundingClientRect()
  return event.clientX >= box.left + container.clientWidth
}

/** Host follow-off button sits beside the column's grandparent frame; return null if that shape is absent. */
export function findFollowTailButton() {
  const root = (() => {
    const column = conversationColumn()
    if (column === null || column.parentElement === null) return null
    return column.parentElement.parentElement
  })()
  if (root === null || root.nextElementSibling === null) return null
  return root.nextElementSibling.querySelector('button')
}

const flowKind = (kind: string) => `[${FLOW_KIND_ATTRIBUTE}="${kind}"]`
/** Settled and optimistic echo rows carry marks at different depths and need separate selectors. */
export const USER_ROW_SELECTOR = flowKind(USER_ROW_KIND)
export const CHAT_USER_ROW_SELECTOR = `${CHAT_FLOW_SELECTOR} ${USER_ROW_SELECTOR}`
export const SUBMISSION_ROW_SELECTOR = `${USER_ROW_SELECTOR}, ${SUBMISSION_ECHO_SELECTOR}`
/** Both faces inside the chat column, asked in one query. */
export const CHAT_ROW_SELECTOR = `${CHAT_USER_ROW_SELECTOR}, ${SUBMISSION_ECHO_SELECTOR}`
/** The reader's own message rows: a settled user row, or a steering message's row the turn took in. */
const CHAT_READER_ROW_SELECTOR = `${CHAT_USER_ROW_SELECTOR}, ${CHAT_FLOW_SELECTOR} ${flowKind(STEERING_ROW_KIND)}`
/** The bubble a steering message stands as until the turn takes it in; it carries no flow kind of its own. */
const CHAT_PENDING_STEERING_SELECTOR = `${CHAT_FLOW_SELECTOR} ${PENDING_STEERING_SELECTOR}`
/** Every row the message fold reads: the reader's own messages, in both shapes the host mounts a steering message, and the submission echo. */
export const CHAT_READER_MESSAGE_ROW_SELECTOR = `${CHAT_READER_ROW_SELECTOR}, ${CHAT_PENDING_STEERING_SELECTOR}, ${SUBMISSION_ECHO_SELECTOR}`

/** Parse ordinary `rgb()` directly; resolve other CSS colour forms through a painted pixel (D97). */
export function colorParts(color: string) {
  const match = /^rgba?\(([^)]+)\)$/.exec(color.trim())
  if (match !== null) {
    const raw = match[1]
    if (raw === undefined) return null
    const parts = raw.split(',').map(part => Number.parseFloat(part))
    if (parts.length < 3 || parts.some(part => !Number.isFinite(part))) return null
    return parts
  }
  const painted = resolveColour(color)
  return painted === null ? null : [painted.red, painted.green, painted.blue, painted.alpha]
}

/** How opaque a computed colour is. An unreadable one counts as 0: an unknown colour is never taken for a fill. */
export function colorAlpha(color: string) {
  const parts = colorParts(color)
  if (parts === null) return 0
  return parts[3] ?? 1
}

/**
 * Prefer the host bubble mark. Without it, breadth-first descent finds the first painted element;
 * fixed depth is unsafe because echo and settled rows differ by a wrapper.
 */
export function userBubble(row: Element) {
  const marked = row.querySelector<HTMLElement>(MESSAGE_BUBBLE_SELECTOR)
  if (marked !== null) return marked
  const queue = Array.from(row.children)
  while (queue.length > 0) {
    const node = queue.shift()
    if (node === undefined) break
    if (node instanceof HTMLElement && colorAlpha(window.getComputedStyle(node).backgroundColor) > 0) return node
    for (const child of node.children) queue.push(child)
  }
  return null
}
