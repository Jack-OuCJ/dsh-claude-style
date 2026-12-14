import { WAIT_ARRIVAL_ATTR, WAIT_STAGE } from '../../constants'
import { stoppedContext } from '../../shared/context-records'
import { observeSendArrival } from '../../shared/send-arrival'
import { motionEase, motionMs, motionValue } from '../../shared/motion'
import type { HostContext } from '@dsh-claude-style/engine/host'

const PENDING = 'data-dsh-claude-context-pending'

/** The host keeps its live region and its scroll pin. Each row joins layout
 * when it enters, so the column only carries that stage's growth (D43, D95). */
export function waitArrival(ctx: HostContext, moving: () => boolean, refresh: () => void) {
  let column: HTMLElement | null = null
  let records: HTMLElement | null = null
  let stopped: Element[] = []
  let shown = false
  let waiting = false
  let entrance: Animation | null = null

  function phase(value: typeof WAIT_STAGE[keyof typeof WAIT_STAGE] | null) {
    if (value === null) column?.removeAttribute(WAIT_ARRIVAL_ATTR)
    else column?.setAttribute(WAIT_ARRIVAL_ATTR, value)
  }

  const stop = observeSendArrival(ctx, {
    moving,
    hold(flow, group, row, answered) {
      if (column !== flow) {
        column = flow
        phase(WAIT_STAGE.message)
      }
      if (!shown && group !== records) {
        records?.removeAttribute(PENDING)
        records = group
        records?.setAttribute(PENDING, '')
      }
      if (entrance) {
        // A new step can replace the live region during its entrance (D43).
        // Retarget the same effect so the replacement inherits the clock.
        const effect = entrance.effect
        if (row && flow.getAttribute(WAIT_ARRIVAL_ATTR) === WAIT_STAGE.waiting
          && effect instanceof KeyframeEffect && effect.target !== row) effect.target = row
        return 'pending'
      }
      if (!shown && records) return 'ready'
      // Keep watching an empty turn for late records. An answer can skip
      // the waiting line but must never suppress the records themselves.
      if (waiting && (shown || answered)) return 'done'
      if (answered) return 'handover'
      return waiting ? 'pending' : 'ready'
    },
    holdStop() {
      // While the bubble is flying its destination cannot move past the
      // stopped rows. Release both titles and the list on the landing frame.
      const retained = stoppedContext(records)
      if (shown || waiting || !retained) return false
      stopped = [retained.heading, retained.tail]
      for (const item of stopped) item.setAttribute(PENDING, '')
      return true
    },
    clear() {
      phase(null)
      for (const item of stopped) item.removeAttribute(PENDING)
      stopped = []
      records?.removeAttribute(PENDING)
      column = records = null
      shown = waiting = false
      entrance?.cancel()
      entrance = null
    },
    advance(row, done) {
      const group = shown ? null : records
      if (group) {
        shown = true
        group.removeAttribute(PENDING)
        phase(waiting ? WAIT_STAGE.late : WAIT_STAGE.records)
      } else {
        waiting = true
        phase(WAIT_STAGE.waiting)
        refresh()
      }
      const animation = (group ?? row).animate([
        { opacity: 0, translate: `0 ${motionValue('--dsh-claude-distance-travel')}`, clipPath: 'inset(0 0 100% 0)' },
        { opacity: 1, translate: '0 0', clipPath: 'inset(0)' },
      ], {
        duration: motionMs(group ? '--dsh-claude-duration-slide' : '--dsh-claude-duration-move'),
        easing: motionEase('--dsh-claude-ease-glide'),
      })
      entrance = animation
      animation.onfinish = animation.oncancel = () => {
        if (entrance !== animation) return
        entrance = null
        if (waiting) phase(null)
        done()
      }
    },
  })
  return { stop, pending: (row: HTMLElement) => !waiting && column?.contains(row) === true }
}
