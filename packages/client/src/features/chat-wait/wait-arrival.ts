import { FOLLOWING_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { WAIT_ARRIVAL_ATTR, WAIT_STAGE } from '../../constants'
import { stoppedContext } from '../../shared/context-records'
import { observeSendArrival } from '../../shared/send-arrival'
import { motionEase, motionMs, motionValue } from '../../shared/motion'
import type { HostContext } from '@dsh-claude-style/engine/host'

const PENDING = 'data-dsh-claude-context-pending'
const RESERVE = 'data-dsh-claude-wait-reserve'
const MESSAGE_MS = motionMs('--dsh-claude-duration-enter')
const RECORDS_MS = motionMs('--dsh-claude-duration-slide')

/** The host keeps its live region and its scroll pin. The echo and the
 * status share one layout change, even across separate commits (D43, D95). */
export function waitArrival(ctx: HostContext, moving: () => boolean, refresh: () => void) {
  let column: HTMLElement | null = null
  let records: HTMLElement | null = null
  let stopped: Element[] = []
  let shown = false
  let waiting = false
  let messageAt = 0
  let entrances: { records?: Animation, waiting?: Animation } = {}

  function phase(value: typeof WAIT_STAGE[keyof typeof WAIT_STAGE] | null) {
    if (value === null) column?.removeAttribute(WAIT_ARRIVAL_ATTR)
    else column?.setAttribute(WAIT_ARRIVAL_ATTR, value)
  }

  function reserve(needed: boolean) {
    column?.toggleAttribute(RESERVE, needed && column.closest(FOLLOWING_TAIL_SELECTOR) !== null)
  }

  const stop = observeSendArrival(ctx, {
    held(now, landing) {
      if (landing && !stopped.length) return moving()
      if (waiting) return false
      // Share the echo's clock across the swap to the keyed user row. Only
      // records join the moving column; the status fades into its final seat.
      if (records && !shown) return now - messageAt < MESSAGE_MS * 0.45 && moving()
      return entrances.records !== undefined || moving()
    },
    hold(flow, group, row, answered) {
      if (column !== flow) {
        column = flow
        messageAt = Number(document.timeline.currentTime)
        phase(WAIT_STAGE.message)
      }
      reserve(!row && !answered && !waiting)
      if (!shown && group !== records) {
        records?.removeAttribute(PENDING)
        records = group
        records?.setAttribute(PENDING, '')
      }
      if (entrances.waiting) {
        // A new step can replace the live region during its entrance (D43).
        const effect = entrances.waiting.effect
        if (row && effect instanceof KeyframeEffect && effect.target !== row) effect.target = row
        return !shown && records ? 'ready' : 'pending'
      }
      if (!shown && records) return 'ready'
      if (entrances.records && (waiting || answered)) return 'pending'
      // Keep watching an empty turn for late records. An answer can skip
      // the waiting line but must never suppress the records themselves.
      if (waiting && (shown || answered)) return 'done'
      if (answered) return 'handover'
      return waiting ? 'pending' : 'ready'
    },
    holdStop() {
      // A stop before the first records appear reveals both titles and the
      // retained list together at the group's ordinary entrance.
      const retained = stoppedContext(records)
      if (shown || waiting || !retained) return false
      // Keep the departed status's space until the titles can take it.
      reserve(true)
      stopped = [retained.heading, retained.tail]
      for (const item of stopped) item.setAttribute(PENDING, '')
      return true
    },
    clear() {
      column?.removeAttribute(RESERVE)
      phase(null)
      for (const item of stopped) item.removeAttribute(PENDING)
      stopped = []
      records?.removeAttribute(PENDING)
      column = records = null
      shown = waiting = false
      entrances.records?.cancel()
      entrances.waiting?.cancel()
      entrances = {}
    },
    advance(row, sync) {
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
      const animation = group ? group.animate([
        { opacity: 0, translate: `0 ${motionValue('--dsh-claude-distance-travel')}`, clipPath: 'inset(0 0 100% 0)' },
        { opacity: 1, translate: '0 0', clipPath: 'inset(0)' },
      ], { duration: RECORDS_MS, easing: motionEase('--dsh-claude-ease-glide') }) : row.animate([
        { opacity: 0, translate: `0 ${motionValue('--dsh-claude-distance-nudge')}` }, {},
      ], { duration: motionMs('--dsh-claude-duration-reveal'), easing: motionEase('--dsh-claude-ease-out') })
      const kind = group ? 'records' : 'waiting'
      entrances[kind] = animation
      animation.onfinish = animation.oncancel = () => {
        if (entrances[kind] !== animation) return
        delete entrances[kind]
        if (waiting && !entrances.waiting && !entrances.records) phase(null)
        sync()
      }
      // A quiet turn may have no further publishes to drive the handover.
      if (!waiting) sync()
    },
  })
  return { stop, pending: (row: HTMLElement) => !waiting && column?.contains(row) === true }
}
