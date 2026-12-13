import { batchAdditions, hasAddedMatch, subscribeMutations } from '@dsh-claude-style/engine/bus'
import { requestFrame } from '@dsh-claude-style/engine/frame'
import { CHAT_TURN_ATTRIBUTE, SUBMISSION_ECHO_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { MESSAGE_ENTER_ATTR, MESSAGE_ENTER_GROW } from '../../constants'
import { motionReduced, readPrefs } from '../../core/prefs'
import { motionMs } from '../../shared/motion'
import { currentRow, lastUserRow, takeFreshEcho, touchesUserRow } from '../../shared/send-rows'

interface Growth {
  row: HTMLElement
  animation: Animation | null
  start: CSSNumberish | null
}

/** Begin on the echo so a slow handover never leaves an empty bubble slot. */
export function watchGrowEnter(handled: WeakSet<Element>) {
  let marked: Growth | null = null
  let previous: HTMLElement | null = null
  let rescue = 0
  let cancelFrame: (() => void) | null = null

  const unwind = () => {
    cancelFrame?.()
    cancelFrame = null
    window.clearTimeout(rescue)
    marked?.row.removeAttribute(MESSAGE_ENTER_ATTR)
    marked = null
    previous = null
  }

  const mark = (row: HTMLElement) => {
    const start = marked?.start ?? marked?.animation?.startTime ?? null
    marked?.row.removeAttribute(MESSAGE_ENTER_ATTR)
    const growth: Growth = { row, animation: null, start }
    marked = growth
    row.setAttribute(MESSAGE_ENTER_ATTR, '')
    cancelFrame?.()
    cancelFrame = requestFrame({
      read() {
        growth.animation = row.getAnimations().find(animation =>
          animation instanceof CSSAnimation && animation.animationName === 'dsh-claude-enter-grow') ?? null
      },
      write() {
        cancelFrame = null
        const animation = growth.animation
        if (animation === null || !row.isConnected) return unwind()
        // A remount within the same turn inherits the original timeline. The old
        // animation can still reject its finished promise after this handover.
        if (start !== null) animation.startTime = start
        const done = () => { if (marked === growth) unwind() }
        void animation.ready.then(() => { growth.start = animation.startTime }, done)
        void animation.finished.then(done, done)
      },
    })
    window.clearTimeout(rescue)
    rescue = window.setTimeout(unwind, motionMs('--dsh-claude-duration-enter') * 4)
  }

  const onRows = (records: MutationRecord[]) => {
    if (readPrefs().messageEnter !== MESSAGE_ENTER_GROW || motionReduced()) return
    if (hasAddedMatch(batchAdditions(records), SUBMISSION_ECHO_SELECTOR)) {
      const echo = takeFreshEcho(handled)
      if (echo !== null) {
        unwind()
        previous = lastUserRow()
        mark(echo)
        return
      }
    }
    if (marked === null || marked.row.isConnected || !touchesUserRow(records)) return
    const row = currentRow(previous)
    if (row === null) return
    const turn = marked.row.getAttribute(CHAT_TURN_ATTRIBUTE)
    if (turn !== null && turn !== row.getAttribute(CHAT_TURN_ATTRIBUTE)) return unwind()
    mark(row)
  }

  const stopRows = subscribeMutations(document.body, { childList: true, subtree: true, beforePaint: true }, onRows)
  return {
    entering() {
      if (marked === null || !marked.row.isConnected) return false
      const state = marked.animation?.playState
      return state !== 'finished' && state !== 'idle'
    },
    reset: unwind,
    stop() {
      stopRows()
      unwind()
    },
  }
}
