import { batchAdditions, forEachAddedMatch, subscribeMutations } from '@dsh-claude-style/engine/bus'
import { conversationColumn, SUBMISSION_ROW_SELECTOR } from '@dsh-claude-style/engine/chat-dom'
import { CHAT_TURN_ATTRIBUTE, SUBMISSION_ECHO_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { MESSAGE_ENTER_ATTR, MESSAGE_ENTER_GROW } from '../../constants'
import { motionReduced, readPrefs } from '../../core/prefs'
import { motionMs } from '../../shared/motion'
import { CHAT_ORIGIN_TTL_MS, observeSendPress } from '../../shared/send-press'
import { CHAT_HANDOVER_WAIT_MS, lastUserRow } from '../../shared/send-rows'

interface Growth {
  row: HTMLElement
  animation: Animation | null
  start: number
  rescue: number
}

const turnOf = (row: HTMLElement | null) => Number(row?.getAttribute(CHAT_TURN_ATTRIBUTE) ?? -1)

/** One clock per local send. The host can replace a row before its first paint (D40). */
export function watchGrowEnter(handled: WeakSet<Element>) {
  const duration = motionMs('--dsh-claude-duration-enter')
  const active = new Map<number, Growth>()
  let sequence = 0
  let latestTurn = -1
  const pending: { id: number, expires: number }[] = []
  function expirePresses() {
    while (pending.length && pending[0].expires <= performance.now()) pending.shift()
  }

  const stopPress = observeSendPress(() => {
    const prefs = readPrefs()
    if (!prefs.chatSend || prefs.messageEnter !== MESSAGE_ENTER_GROW || motionReduced()) return
    // A press can land between removal of the echo and insertion of its row.
    // Leave that handover intact until the host shows what replaced it.
    latestTurn = Math.max(latestTurn, turnOf(lastUserRow()))
    expirePresses()
    pending.push({ id: ++sequence, expires: performance.now() + CHAT_ORIGIN_TTL_MS })
  })

  function clear(id: number) {
    const growth = active.get(id)
    if (!growth) return
    active.delete(id)
    window.clearTimeout(growth.rescue)
    growth.row.removeAttribute(MESSAGE_ENTER_ATTR)
  }

  function reset() {
    pending.length = 0
    latestTurn = -1
    for (const id of active.keys()) clear(id)
  }

  // A finished echo still owns its place in the host's list. It may remount
  // while the next press is waiting for its own bubble (D43).
  function finish(id: number, growth: Growth) {
    if (active.get(id) !== growth) return
    if (!growth.row.matches(SUBMISSION_ECHO_SELECTOR)) return clear(id)
    growth.row.removeAttribute(MESSAGE_ENTER_ATTR)
    growth.animation = null
  }

  function mark(id: number, row: HTMLElement) {
    latestTurn = Math.max(latestTurn, turnOf(row))
    const previous = active.get(id)
    const now = Number(document.timeline.currentTime)
    const start = previous?.start ?? now
    if (previous) {
      window.clearTimeout(previous.rescue)
      previous.row.removeAttribute(MESSAGE_ENTER_ATTR)
    }
    const growth: Growth = { row, start, animation: null, rescue: 0 }
    active.set(id, growth)
    if (previous?.animation === null || now - start >= duration) return finish(id, growth)
    row.setAttribute(MESSAGE_ENTER_ATTR, '')
    // Resolve the CSS clock before paint. A later frame or animation.ready can
    // leave a replacement at scale(0) for a frame, or miss the first node entirely.
    const animation = row.getAnimations().find(item =>
      item instanceof CSSAnimation && item.animationName === 'dsh-claude-enter-grow')
    if (!animation) return clear(id)
    animation.startTime = start
    growth.animation = animation
    void animation.finished.then(() => finish(id, growth), () => {
      if (active.get(id) === growth && row.isConnected) clear(id)
    })
  }

  function onRows(records: MutationRecord[]) {
    if (pending.length) expirePresses()
    if (!pending.length && !active.size) return
    const echoes: HTMLElement[] = []
    const rows: HTMLElement[] = []
    forEachAddedMatch(batchAdditions(records), SUBMISSION_ROW_SELECTOR, row => {
      if (!(row instanceof HTMLElement) || !row.isConnected || !conversationColumn()?.contains(row)) return
      if (!row.matches(SUBMISSION_ECHO_SELECTOR)) rows.push(row)
      else if (!handled.has(row)) {
        handled.add(row)
        echoes.push(row)
      }
    })
    // A new send appends its echo. Older echoes can turn into keyed rows in
    // the very same commit, even when the two drafts have identical text.
    for (const [id, growth] of active) {
      if (growth.row.isConnected) continue
      const turn = growth.row.getAttribute(CHAT_TURN_ATTRIBUTE)
      const index = rows.findIndex(row => {
        const next = row.getAttribute(CHAT_TURN_ATTRIBUTE)
        return turn !== null ? next === turn : next === null || Number(next) > latestTurn
      })
      // A retry replaces an unconfirmed, still growing echo without a durable
      // row. Reserve the appended echoes for those presses. A completed echo
      // may still remount in its old slot while the new send is pending.
      if (index < 0 && turn === null && growth.animation && echoes.length && echoes.length <= pending.length) {
        clear(id)
        continue
      }
      const row = index >= 0 ? rows.splice(index, 1)[0] : turn === null ? echoes.shift() : undefined
      if (row) mark(id, row)
      // A gap between commits is normal; bound the lifetime of a lost row.
      else if (!growth.rescue) growth.rescue = window.setTimeout(() => {
        if (active.get(id) === growth) clear(id)
      }, CHAT_HANDOVER_WAIT_MS)
    }
    // Durable input is appended in turn order. A fast submission can replace
    // its echo before the observer runs. History reuses earlier turn numbers.
    if (!pending.length) return
    const fresh = rows.filter(row => turnOf(row) > latestTurn)
    for (const row of [...fresh, ...echoes]) {
      const press = pending.shift()
      if (!press) break
      mark(press.id, row)
    }
  }

  const stopRows = subscribeMutations(document.body, { childList: true, subtree: true, beforePaint: true }, onRows)
  return {
    entering() {
      for (const { row, animation } of active.values()) {
        if (row.isConnected && animation?.playState === 'running') return true
      }
      return false
    },
    reset,
    stop() {
      stopPress()
      stopRows()
      reset()
    },
  }
}
