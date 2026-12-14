import { CONTEXT_ROW_KIND, FLOW_KIND_ATTRIBUTE, PROCESS_CONTENT_SELECTOR, PROCESS_EXPANDED_MODE_ATTRIBUTE, PROCESS_GROUP_SELECTOR, TURN_PROCESS_ROW_KIND, TURN_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'

/** D3: the host keeps the heading and the same group between the message
 * and the status, then replaces the status with the tail on a bare stop. */
export function processHeading(row: Element | null | undefined) {
  return row?.getAttribute(FLOW_KIND_ATTRIBUTE) === TURN_PROCESS_ROW_KIND ? row : null
}

export function processTail(row: Element | null | undefined) {
  const tail = row?.nextElementSibling
  return tail?.matches(TURN_TAIL_SELECTOR) ? tail : null
}

function contextRecords(group: Element | null | undefined) {
  if (!(group instanceof HTMLElement) || !group.matches(PROCESS_GROUP_SELECTOR)) return null
  const heading = processHeading(group.previousElementSibling)
  if (!heading) return null
  const content = group.querySelector(PROCESS_CONTENT_SELECTOR)
  if (!content?.childElementCount) return null
  for (const row of content.children) {
    if (row.getAttribute(FLOW_KIND_ATTRIBUTE) !== CONTEXT_ROW_KIND) return null
  }
  return { group, heading, content }
}

export function liveContext(group: Element | null | undefined) {
  return group?.hasAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE) ? contextRecords(group) : null
}

export function messageContext(message: HTMLElement | null) {
  const heading = message?.nextElementSibling
  return liveContext(heading?.nextElementSibling)?.group ?? null
}

export function stoppedContext(group: HTMLElement | null | undefined) {
  const tail = processTail(group)
  if (!group?.isConnected || !tail || group.hasAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE)) return null
  const records = contextRecords(group)
  return records && { ...records, tail }
}
