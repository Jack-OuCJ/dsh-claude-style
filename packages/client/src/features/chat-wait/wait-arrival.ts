import { WAIT_ARRIVAL_ATTR, WAIT_STAGE } from '../../constants'
import { stoppedContext } from '../../shared/context-records'
import { observeSendArrival } from '../../shared/send-arrival'
import { motionEase, motionMs, motionValue } from '../../shared/motion'
import type { HostContext } from '@dsh-claude-style/engine/host'

const PENDING = 'data-dsh-claude-context-pending'
const MESSAGE_MS = motionMs('--dsh-claude-duration-enter')
const RECORDS_MS = motionMs('--dsh-claude-duration-slide')
const OPEN_MS = motionMs('--dsh-claude-duration-dot-hub-in')
const RISE_MS = motionMs('--dsh-claude-duration-roll')

/** One timeline survives status replacement. The host's tail pin follows the
 * animated box; the visual line finishes its shorter rise within it (D118). */
function openStatus(row: HTMLElement) {
  const rise = `calc(${motionValue('--dsh-claude-distance-rise')} / 2)`
  return row.animate([
    { height: '0px', marginTop: '0px', opacity: 0, translate: `0 ${rise}`, easing: motionEase('--dsh-claude-ease-roll') },
    { opacity: 1, translate: '0 0', offset: RISE_MS / OPEN_MS },
    {},
  ], { duration: OPEN_MS })
}

export function waitArrival(ctx: HostContext, moving: () => boolean, refresh: () => void) {
  let column: HTMLElement | null = null
  let records: HTMLElement | null = null
  let stopped: Element[] = []
  let shown = false
  let waiting = false
  let stable = false
  let messageAt = 0
  let entrances: { records?: Animation, waiting?: Animation } = {}

  function phase(value: typeof WAIT_STAGE[keyof typeof WAIT_STAGE] | null) {
    if (value === null) column?.removeAttribute(WAIT_ARRIVAL_ATTR)
    else column?.setAttribute(WAIT_ARRIVAL_ATTR, value)
  }

  const stop = observeSendArrival(ctx, {
    held(now) {
      if (waiting) return false
      // Records may join a moving echo. A status needs a full paint at rest,
      // including the resize delivery after this frame's read (D40).
      if (records && !shown) return now - messageAt < MESSAGE_MS * 0.45 && moving()
      const rested = stable
      stable = !entrances.records && !moving()
      return !stable || !rested
    },
    hold(flow, group, row, answered, ended) {
      if (column !== flow) {
        column = flow
        messageAt = Number(document.timeline.currentTime)
        phase(WAIT_STAGE.message)
      }
      if (!shown && group !== records) {
        stable = false
        records?.removeAttribute(PENDING)
        records = group
        records?.setAttribute(PENDING, '')
      }
      if (entrances.waiting) {
        // A new step can replace the live region during its entrance (D43).
        const effect = entrances.waiting.effect
        if (row && effect instanceof KeyframeEffect && effect.target !== row) effect.target = row
        if (ended && entrances.waiting.playState === 'running') {
          const current = entrances.waiting.currentTime
          entrances.waiting.pause()
          entrances.waiting.currentTime = current
        }
        return !shown && records ? 'ready' : 'pending'
      }
      if (!shown && records) return 'ready'
      if (entrances.records && (waiting || answered)) return 'pending'
      // Keep watching an empty turn for late records. An answer can skip
      // the waiting line but must never suppress the records themselves.
      if (waiting) return shown || answered ? 'done' : 'pending'
      if ((answered || !row) && column.getAttribute(WAIT_ARRIVAL_ATTR) === WAIT_STAGE.settled) return 'pending'
      return 'ready'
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
      shown = waiting = stable = false
      entrances.records?.cancel()
      entrances.waiting?.cancel()
      entrances = {}
    },
    advance(row, sync) {
      const group = shown ? null : records
      let animation: Animation
      if (group) {
        shown = true
        group.removeAttribute(PENDING)
        if (!entrances.waiting) phase(waiting ? WAIT_STAGE.late : WAIT_STAGE.records)
        animation = group.animate([
          { opacity: 0, translate: `0 ${motionValue('--dsh-claude-distance-travel')}`, clipPath: 'inset(0 0 100% 0)' },
          { opacity: 1, translate: '0 0', clipPath: 'inset(0)' },
        ], { duration: RECORDS_MS, easing: motionEase('--dsh-claude-ease-glide') })
      } else if (row) {
        waiting = true
        phase(WAIT_STAGE.waiting)
        animation = openStatus(row)
      } else {
        // A missing status or an early answer must not keep the message's
        // controls hidden after its landing (send-flight.css).
        phase(WAIT_STAGE.settled)
        return
      }
      const kind = group ? 'records' : 'waiting'
      entrances[kind] = animation
      if (!group) refresh()
      animation.onfinish = animation.oncancel = () => {
        if (entrances[kind] !== animation) return
        delete entrances[kind]
        if (waiting && !entrances.waiting) phase(entrances.records ? WAIT_STAGE.late : null)
        if (!group) refresh()
        sync()
      }
      // A quiet turn may have no further publishes to drive the handover.
      if (!waiting) sync()
    },
  })
  // Once opacity starts rising, changes use the normal swap. The wording
  // lock only starts after the entire line has cleared its clip.
  function presentation(row: HTMLElement) {
    if (!column?.contains(row)) return 'visible'
    if (!waiting) return 'hidden'
    if (!entrances.waiting) return 'visible'
    return Number(entrances.waiting.currentTime) > 0 ? 'opening' : 'hidden'
  }
  return { stop, presentation }
}
