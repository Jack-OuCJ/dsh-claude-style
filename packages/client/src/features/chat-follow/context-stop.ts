import { CONTEXT_ROW_KIND, FLOW_KIND_ATTRIBUTE, PROCESS_ACTIVITY_SELECTOR, PROCESS_BODY_SELECTOR, PROCESS_CONTENT_SELECTOR, PROCESS_EXPANDED_MODE_ATTRIBUTE, PROCESS_GROUP_SELECTOR, TURN_PROCESS_ROW_KIND, TURN_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { inPagePixels } from '../../shared/page-zoom'

function onlyContext(content: Element) {
  if (!content.childElementCount) return false
  for (const row of content.children) {
    if (row.getAttribute(FLOW_KIND_ATTRIBUTE) !== CONTEXT_ROW_KIND) return false
  }
  return true
}

// A stopped turn keeps the same open context list. Two headings take space
// above it while the waiting row leaves below it. Only their difference moves
// the scroll pin; the list itself needs the full change above it (D95).
function liveRecords(running: HTMLElement | undefined) {
  const group = running?.previousElementSibling
  if (!group?.matches(PROCESS_GROUP_SELECTOR) || !group.hasAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE)) return null
  const heading = group.previousElementSibling
  if (heading?.getAttribute(FLOW_KIND_ATTRIBUTE) !== TURN_PROCESS_ROW_KIND) return null
  const body = group.querySelector<HTMLElement>(PROCESS_BODY_SELECTOR)
  const content = body?.querySelector(PROCESS_CONTENT_SELECTOR)
  if (!body || !content || !onlyContext(content)) return null
  // Measure relative to the row before both headings, so scroll and any
  // in-flight translation of the column cancel from the measurement.
  const anchor = heading.previousElementSibling
  if (!anchor) return null
  const gap = () => inPagePixels(body.getBoundingClientRect().top - anchor.getBoundingClientRect().bottom)
  return { group, heading, body, content, anchor, gap, before: gap() }
}

export function createContextStop() {
  let live: ReturnType<typeof liveRecords> = null
  let animations: Animation[] = []
  const cancel = () => {
    for (const animation of animations) animation.cancel()
    animations = []
  }
  return {
    cancel,
    reset() {
      cancel()
      live = null
    },
    // Read on the column's existing size subscription, after the host pin.
    measure(running: HTMLElement | undefined) {
      const previous = live
      live = liveRecords(running)
      if (!previous || live !== null) return null
      const { group, heading, body, content, anchor, before, gap } = previous
      // A final tool row or answer can arrive in the same commit as the tail.
      if (!content.isConnected || body.hidden || group.hasAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE)
        || group.previousElementSibling !== heading || heading.previousElementSibling !== anchor
        || !group.nextElementSibling?.matches(TURN_TAIL_SELECTOR) || !onlyContext(content)) return null
      const summary = group.querySelector(PROCESS_ACTIVITY_SELECTOR)
      const shift = gap() - before
      if (!summary || shift <= 0) return null
      return (timing: KeyframeAnimationOptions) => {
        cancel()
        // Reveal each title only as the moving records clear its text.
        const reveal = (node: Element, offset: number) => node.animate([
          { opacity: 0 }, { opacity: 0, offset }, { opacity: 1 },
        ], timing)
        animations = [
          body.animate([{ transform: `translateY(${-shift}px)` }, { transform: 'translateY(0px)' }], timing),
          reveal(heading, 0.6),
          reveal(summary, 0.9),
        ]
        const records = animations[0]
        records.onfinish = () => { if (animations[0] === records) cancel() }
      }
    },
  }
}
