import { PROCESS_ACTIVITY_SELECTOR, PROCESS_BODY_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { liveContext, processHeading, processTail, stoppedContext } from '../../shared/context-records'
import { inPagePixels } from '../../shared/page-zoom'

// A stopped turn keeps the same open context list. Two headings take space
// above it while the waiting row leaves below it. Only their difference moves
// the scroll pin; the list itself needs the full change above it (D118).
function liveRecords(running: HTMLElement | undefined) {
  const records = liveContext(running?.previousElementSibling)
  if (!records) return null
  const { group, heading, content } = records
  const body = group.querySelector<HTMLElement>(PROCESS_BODY_SELECTOR)
  if (!body) return null
  // Measure relative to the row before both headings, so scroll and any
  // in-flight translation of the column cancel from the measurement.
  const anchor = heading.previousElementSibling
  if (!anchor) return null
  const gap = () => inPagePixels(body.getBoundingClientRect().top - anchor.getBoundingClientRect().bottom)
  return { group, heading, body, content, anchor, gap, before: gap() }
}

export function createContextStop() {
  let live: ReturnType<typeof liveRecords> = null
  let bare: Element | null = null
  let animations: Animation[] = []
  const cancel = () => {
    for (const animation of animations) animation.cancel()
    animations = []
  }
  const play = (effects: Animation[]) => {
    cancel()
    animations = effects
    for (const effect of effects) effect.startTime = document.timeline.currentTime
    effects[0].onfinish = () => { if (animations === effects) cancel() }
  }
  return {
    cancel,
    retained: () => processTail(bare) !== null || stoppedContext(live?.group) !== null,
    reset() {
      cancel()
      live = bare = null
    },
    // Read on the column's existing size subscription, after the host pin.
    measure(running: HTMLElement | undefined) {
      const previous = live
      const empty = bare
      live = liveRecords(running)
      bare = processHeading(running?.previousElementSibling)
      // With no injections the heading itself replaces the wait. An answer
      // or a tool between it and the tail keeps its ordinary stream timing.
      if (!running && empty?.isConnected && processTail(empty)) {
        return (timing: KeyframeAnimationOptions) => play([empty.animate([{ opacity: 0 }, { opacity: 1 }], timing)])
      }
      if (!previous || live !== null) return null
      const { group, heading, body, content, anchor, before, gap } = previous
      // A final tool row or answer can arrive in the same commit as the tail.
      const stopped = stoppedContext(group)
      if (!stopped || body.hidden || stopped.content !== content || stopped.heading !== heading
        || heading.previousElementSibling !== anchor) return null
      const summary = group.querySelector(PROCESS_ACTIVITY_SELECTOR)
      const shift = gap() - before
      if (!summary || shift <= 0) return null
      return (timing: KeyframeAnimationOptions) => {
        // Reveal each title only as the moving records clear its text.
        const reveal = (node: Element, offset: number) => node.animate([
          { opacity: 0 }, { opacity: 0, offset }, { opacity: 1 },
        ], timing)
        play([
          body.animate([{ transform: `translateY(${-shift}px)` }, { transform: 'translateY(0px)' }], timing),
          reveal(heading, 0.6),
          reveal(summary, 0.9),
        ])
      }
    },
  }
}
