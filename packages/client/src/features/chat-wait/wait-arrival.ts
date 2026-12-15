import { WAIT_ARRIVAL_ATTR, WAIT_STAGE } from '../../constants'
import { stoppedContext } from '../../shared/context-records'
import { observeSendArrival } from '../../shared/send-arrival'
import { motionEase, motionMs, motionValue } from '../../shared/motion'
import type { HostContext } from '@dsh-claude-style/engine/host'

const PENDING = 'data-dsh-claude-context-pending'
const MESSAGE_MS = motionMs('--dsh-claude-duration-enter')
const RECORDS_MS = motionMs('--dsh-claude-duration-slide')

/** The host keeps its live region and its scroll pin. Each row joins layout
 * when it enters, so the column only carries that stage's growth (D43, D95). */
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

  const stop = observeSendArrival(ctx, {
    held(now, landing) {
      if (landing && !stopped.length) return moving()
      if (waiting) return false
      if (shown) return entrances.records !== undefined && Number(entrances.records.currentTime) < RECORDS_MS / 2
      // Share the echo's clock across the swap to the keyed user row. Give
      // the host a little more of that entrance to supply a missing group.
      return now - messageAt < MESSAGE_MS * (records ? 0.45 : 0.65) && moving()
    },
    hold(flow, group, row, answered) {
      if (column !== flow) {
        column = flow
        messageAt = Number(document.timeline.currentTime)
        phase(WAIT_STAGE.message)
      }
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
      const animation = (group ?? row).animate([
        { opacity: 0, translate: `0 ${motionValue('--dsh-claude-distance-travel')}`, clipPath: 'inset(0 0 100% 0)' },
        { opacity: 1, translate: '0 0', clipPath: 'inset(0)' },
      ], {
        duration: group ? RECORDS_MS : motionMs('--dsh-claude-duration-move'),
        easing: motionEase('--dsh-claude-ease-glide'),
      })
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
