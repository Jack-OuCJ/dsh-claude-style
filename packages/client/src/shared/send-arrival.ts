import { CHAT_RUNNING_HOLDING_ATTRIBUTE, CHAT_RUNNING_SELECTOR, CHAT_TURN_ATTRIBUTE, SUBMISSION_ECHO_SELECTOR, TURN_ERROR_SELECTOR, TURN_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { subscribeMutations } from '@dsh-claude-style/engine/bus'
import { conversationColumn, conversationScroller } from '@dsh-claude-style/engine/chat-dom'
import { conversationSession, findChatTarget, inCurrentConversation, observeSession, readTurnActivity } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import { requestFrame } from '@dsh-claude-style/engine/frame'
import { skin } from '@dsh-claude-style/engine/skin'
import { motionReduced, readPrefs, subscribePrefs } from '../core/prefs'
import { observeSendPress, CHAT_ORIGIN_TTL_MS } from './send-press'
import { CHAT_HANDOVER_WAIT_MS, currentRow, lastUserRow } from './send-rows'
import { messageContext } from './context-records'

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
  ended?: boolean
  landing?: boolean
  ready?: boolean
}

interface Presentation {
  held(now: number, landing: boolean): boolean
  hold(flow: HTMLElement, group: HTMLElement | null, row: HTMLElement | null, answered: boolean): 'ready' | 'pending' | 'done' | 'handover'
  holdStop(): boolean
  advance(row: HTMLElement, sync: () => void): void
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

  function checkPosition(send: Arrival) {
    if (cancelFrame !== undefined) return
    let held = false
    cancelFrame = requestFrame({
      read(now) { held = view.held(now, send.landing === true) },
      write() {
        cancelFrame = undefined
        if (active?.sequence !== send.sequence) return
        if (send.landing) return held ? checkPosition(send) : clear()
        if (!send.ready || send.ended || !send.message?.isConnected || !send.running?.isConnected) return
        if (held) return checkPosition(send)
        view.advance(send.running, () => sync(send))
      },
    })
  }

  function finish(send: Arrival) {
    if (send.answered || !view.holdStop()) return clear()
    send.landing = true
    checkPosition(send)
  }

  function sync(send: Arrival) {
    if (active !== send || send.session === null || send.landing) return
    const flow = conversationColumn()
    if (flow === null || !inCurrentConversation(flow)) return
    const target = findChatTarget(ctx, send.session)
    const snapshot = target?.getSnapshot()
    const latest = snapshot?.timeline.turnOrder.at(-1)
    if (latest !== undefined && latest !== send.priorTurn) {
      send.turn ??= latest
      const turn = snapshot?.timeline.turns.get(send.turn)
      if (latest !== send.turn) return clear()
      if (snapshot && turn) {
        // The snapshot can lead React by a frame. Keep a pending status out
        // of layout until its DOM replacement has actually arrived (D43).
        send.ended = turn.end !== undefined
        const activity = readTurnActivity(snapshot, turn)
        send.answered = activity?.kind === 'assistant' && activity.newest === 'text'
      }
    }
    const row = flow.querySelector<HTMLElement>(CHAT_RUNNING_SELECTOR)
    if (row?.hasAttribute(CHAT_RUNNING_HOLDING_ATTRIBUTE)) send.ended = true
    if (send.ended && row === null) return finish(send)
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
      if (flow.querySelector(`${TURN_TAIL_SELECTOR}${turn}, ${TURN_ERROR_SELECTOR}${turn}`)) return finish(send)
    }
    if (send.running !== null && row === null && send.turn === undefined) return finish(send)
    send.running = row
    const action = view.hold(flow, messageContext(send.message), row, send.answered)
    if (action === 'done') return clear()
    if (action === 'handover') {
      send.landing = true
      return checkPosition(send)
    }
    send.ready = action === 'ready'
    if (send.ready && row !== null && !send.ended) checkPosition(send)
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
    const { readerHold } = skin()
    stopWatch = subscribeMutations(document.body, {
      beforePaint: true, childList: true, subtree: true, skipQuiet: true,
      attributes: true, attributeFilter: [readerHold, CHAT_RUNNING_HOLDING_ATTRIBUTE],
    }, records => {
      if (active !== send) return
      if (records.some(record => record.attributeName === readerHold && record.target === conversationScroller()
        && (record.target as Element).hasAttribute(readerHold))) return clear()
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
