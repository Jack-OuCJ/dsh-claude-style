import { observeSendArrival } from '../../shared/send-arrival'
import { motionEase, motionMs, motionValue } from '../../shared/motion'
import type { HostContext } from '@dsh-claude-style/engine/host'

const ARRIVAL = 'data-dsh-claude-wait-arrival'

/** Keep the host's live region, layout and outer counter-slide intact (D43, D95). */
export function waitArrival(ctx: HostContext, moving: () => boolean, refresh: () => void) {
  let column: HTMLElement | null = null
  let fades: Animation[] = []
  const stop = observeSendArrival(ctx, {
    moving,
    hold(flow, reserve) {
      column = flow
      const phase = reserve ? 'reserve' : 'pending'
      if (flow.getAttribute(ARRIVAL) !== phase) flow.setAttribute(ARRIVAL, phase)
    },
    clear() {
      column?.removeAttribute(ARRIVAL)
      column = null
      for (const fade of fades) fade.cancel()
      fades = []
    },
    reveal(row, done) {
      const start = fades[0]?.startTime
      for (const fade of fades) fade.cancel()
      fades = []
      column?.removeAttribute(ARRIVAL)
      column = null
      refresh()
      // D9: the divider and the content (including the brand icon and clock)
      // enter together; each returns to its own host opacity and transform.
      for (const child of row.children) {
        if (child.hasAttribute('aria-live')) continue
        fades.push(child.animate([
          { opacity: 0, translate: `0 ${motionValue('--dsh-claude-distance-nudge')}` }, {},
        ], { duration: motionMs('--dsh-claude-duration-reveal'), easing: motionEase('--dsh-claude-ease-out') }))
      }
      // A replacement inherits the same fade. Its predecessor's cancellation
      // cannot complete it, even when both rows mounted in one frame.
      const current = fades
      if (start != null) for (const fade of current) fade.startTime = start
      void Promise.allSettled(current.map(fade => fade.finished)).then(() => {
        if (fades === current) done()
      })
    },
  })
  return { stop, pending: (row: HTMLElement) => column?.contains(row) === true }
}
