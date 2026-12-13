import { CHAT_RUNNING_HOLDING_ATTRIBUTE, CHAT_RUNNING_SELECTOR, CHAT_TURN_ATTRIBUTE, FOLLOWING_TAIL_SELECTOR, SUBMISSION_ECHO_SELECTOR, TURN_ERROR_SELECTOR, TURN_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { subscribeMutations } from '@dsh-claude-style/engine/bus'
import { conversationColumn, conversationScroller } from '@dsh-claude-style/engine/chat-dom'
import { conversationSession, findChatTarget, inCurrentConversation, observeSession, readTurnActivity } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import { requestFrame } from '@dsh-claude-style/engine/frame'
import { READER_HOLD_ATTR } from '../constants'
import { motionReduced, readPrefs, subscribePrefs } from '../core/prefs'
import { observeSendPress, CHAT_ORIGIN_TTL_MS } from './send-press'
import { CHAT_HANDOVER_WAIT_MS, currentRow, lastUserRow } from './send-rows'

interface Arrival {
  sequence: number
  session: string | null
  priorTurn: number | undefined
  turn?: number
  previous: HTMLElement | null
  message: HTMLElement | null
  flow: HTMLElement | null
  running: HTMLElement | null
  answered: boolean
  fading?: boolean
}

interface Presentation {
  moving(): boolean
  hold(flow: HTMLElement, reserve: boolean): void
  reveal(row: HTMLElement, done: () => void): void
  clear(): void
}

/** D40, D91, D95: one local press can own the entrance of one new turn.
 * The origin window bounds unconfirmed intent only. A confirmed send lives
 * through the echo swap, even if the host supplies the status much later. */
export function observeSendArrival(ctx: HostContext, view: Presentation) {
  let serial = 0
  let active: Arrival | null = null
  let expire = 0
  let stopWatch: (() => void) | undefined
  let stopTarget: (() => void) | undefined
  let cancelFrame: (() => void) | undefined

  function clear() {
    active = null
    window.clearTimeout(expire)
    stopWatch?.()
    stopTarget?.()
    cancelFrame?.()
    stopWatch = stopTarget = cancelFrame = undefined
    view.clear()
  }

  function reveal(send: Arrival, row: HTMLElement) {
    send.fading = true
    view.reveal(row, () => { if (active === send) clear() })
  }

  function checkPosition(send: Arrival) {
    if (cancelFrame !== undefined) return
    let moving = false
    cancelFrame = requestFrame({
      read() { moving = view.moving() },
      write() {
        cancelFrame = undefined
        if (active?.sequence !== send.sequence) return
        if (!send.message?.isConnected || !send.running?.isConnected) return
        if (moving) return checkPosition(send)
        // A fast answer owns its ordinary streaming status without an entrance.
        if (send.answered) return clear()
        reveal(send, send.running)
      },
    })
  }

  function sync(send: Arrival) {
    if (active !== send || send.session === null) return
    const flow = conversationColumn()
    if (flow === null || !inCurrentConversation(flow)) return
    const target = findChatTarget(ctx, send.session)
    const snapshot = target?.getSnapshot()
    const latest = snapshot?.timeline.turnOrder.at(-1)
    if (latest !== undefined && latest !== send.priorTurn) {
      send.turn ??= latest
      const turn = snapshot?.timeline.turns.get(send.turn)
      if (latest !== send.turn || turn?.end !== undefined) return clear()
      if (snapshot && turn) {
        const activity = readTurnActivity(snapshot, turn)
        if (activity?.kind === 'assistant' && activity.newest === 'text') send.answered = true
        if (send.answered && send.running === null) return clear()
      }
    }
    const row = flow.querySelector<HTMLElement>(CHAT_RUNNING_SELECTOR)
    if (row?.hasAttribute(CHAT_RUNNING_HOLDING_ATTRIBUTE)) return clear()
    if (send.fading) {
      if (row !== null && row !== send.running) {
        send.running = row
        reveal(send, row)
      }
      return
    }
    if (stopTarget === undefined && target !== null) stopTarget = target.subscribe(() => sync(send))
    if (!send.message?.isConnected) {
      const row = currentRow(send.previous)
      // A history remount has a new node but the same turn. Only an echo or
      // the new turn's user row can confirm a local press (D91).
      if (row !== null && (row.matches(SUBMISSION_ECHO_SELECTOR) ||
        (send.turn !== undefined && row.getAttribute(CHAT_TURN_ATTRIBUTE) === String(send.turn)))) {
        send.message = row
        window.clearTimeout(expire)
      } else if (send.flow === null) return
      else if (send.message !== null) {
        send.message = null
        // The echo and user row can land in different commits (D43).
        if (send.turn === undefined) expire = window.setTimeout(clear, CHAT_HANDOVER_WAIT_MS)
      }
    }
    if (send.flow !== flow) {
      view.clear()
      send.flow = flow
    }
    if (send.turn !== undefined) {
      const turn = `[${CHAT_TURN_ATTRIBUTE}="${send.turn}"]`
      if (flow.querySelector(`${TURN_TAIL_SELECTOR}${turn}, ${TURN_ERROR_SELECTOR}${turn}`)) return clear()
    }
    if (send.running !== null && row === null && send.turn === undefined) return clear()
    send.running = row
    view.hold(flow, row === null && !send.answered && flow.closest(FOLLOWING_TAIL_SELECTOR) !== null)
    if (row !== null) checkPosition(send)
  }

  const enabled = () => !motionReduced() && (readPrefs().chatAnimations || readPrefs().chatSend)
  const stopPress = observeSendPress(() => {
    if (!enabled()) return
    const session = conversationSession()
    const flow = conversationColumn()
    // A steering or queued instruction belongs to the turn already on screen.
    if (flow?.querySelector(`${CHAT_RUNNING_SELECTOR}, ${SUBMISSION_ECHO_SELECTOR}`)) return
    const snapshot = session === null ? null : findChatTarget(ctx, session)?.getSnapshot()
    const priorTurn = snapshot?.timeline.turnOrder.at(-1)
    if (priorTurn !== undefined && snapshot?.timeline.turns.get(priorTurn)?.status === 'open') return
    clear()
    const send: Arrival = { sequence: ++serial, session, priorTurn, previous: lastUserRow(), message: null, flow: null, running: null, answered: false }
    active = send
    expire = window.setTimeout(clear, CHAT_ORIGIN_TTL_MS)
    stopWatch = subscribeMutations(document.body, {
      beforePaint: true, childList: true, subtree: true, skipQuiet: true,
      attributes: true, attributeFilter: [READER_HOLD_ATTR, CHAT_RUNNING_HOLDING_ATTRIBUTE],
    }, records => {
      if (active !== send) return
      if (records.some(record => record.attributeName === READER_HOLD_ATTR && record.target === conversationScroller()
        && (record.target as Element).hasAttribute(READER_HOLD_ATTR))) return clear()
      sync(send)
    })
  })
  const stopSession = observeSession(session => {
    if (active?.session === null && session !== null) {
      // A first send from the home composer creates its own conversation.
      active.session = session
      sync(active)
    } else clear()
  })
  const stopPrefs = subscribePrefs(() => { if (!enabled()) clear() })
  return () => {
    stopSession()
    stopPrefs()
    stopPress()
    clear()
  }
}
