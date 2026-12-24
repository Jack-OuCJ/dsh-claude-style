import { CONTEXT_ROW_KIND, FLOW_KIND_ATTRIBUTE, PROCESS_BODY_SELECTOR, PROCESS_CONTENT_SELECTOR, PROCESS_GROUP_SELECTOR, TOOL_CALL_KIND } from '@dsh-claude-style/contracts/dom'
import { observeMatches, subscribeMutations } from '@dsh-claude-style/engine/bus'
import { PROCESS_COLUMN_ATTR } from '../../constants'

const SINGLE_CALL = 'data-dsh-claude-single-call'

function markSingle(content: Element) {
  // Session context injections precede even a turn with one ordinary call.
  // Leave their rows intact; a reasoning step or second call keeps the header.
  let single = false
  for (const row of content.children) {
    const kind = row.getAttribute(FLOW_KIND_ATTRIBUTE)
    if (kind === CONTEXT_ROW_KIND) continue
    if (single || kind !== TOOL_CALL_KIND) {
      single = false
      break
    }
    single = true
  }
  content.closest(PROCESS_GROUP_SELECTOR)?.toggleAttribute(SINGLE_CALL, single)
}

/** A reader interacting with the lone row has opened its process. Ask the
 * host's searchable fold to reveal itself without moving focus (DSH 0.3.0-rc.4
 * useSearchableHidden, D88), so a second call cannot hide the active detail. */
function revealSingle(event: Event) {
  if (!(event.target instanceof Element)) return
  const body = event.target.closest(PROCESS_BODY_SELECTOR)
  if (body?.getAttribute('hidden') === 'until-found' && body.parentElement?.hasAttribute(SINGLE_CALL)) {
    body.dispatchEvent(new Event('beforematch'))
  }
}

/**
 * Draws an open process group's rows as one card (process-column.css). The
 * feature runs only while the column layout is chosen, so the attribute the
 * stylesheet reads comes off with it and the flat layout is the host's own.
 */
export function install() {
  document.body.setAttribute(PROCESS_COLUMN_ATTR, '')
  const contents = observeMatches(PROCESS_CONTENT_SELECTOR, (): void => contents.all().forEach(markSingle))
  contents.all().forEach(markSingle)
  const stop = subscribeMutations(document.body, { childList: true, subtree: true }, records => {
    for (const { target } of records) if (target instanceof Element && target.matches(PROCESS_CONTENT_SELECTOR)) markSingle(target)
  })
  document.addEventListener('click', revealSingle, true)
  document.addEventListener('focusin', revealSingle, true)
  return () => {
    document.removeEventListener('click', revealSingle, true)
    document.removeEventListener('focusin', revealSingle, true)
    stop()
    for (const content of contents.all()) content.closest(PROCESS_GROUP_SELECTOR)?.removeAttribute(SINGLE_CALL)
    contents.release()
    document.body.removeAttribute(PROCESS_COLUMN_ATTR)
  }
}
