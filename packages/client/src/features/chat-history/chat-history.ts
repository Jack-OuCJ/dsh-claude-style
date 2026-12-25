import { FLOW_KIND_ATTRIBUTE, FOLLOWING_TAIL_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { sessionColumn, followingScroller, tailGap } from '@dsh-claude-style/engine/chat-dom'
import { observeSize, subscribeMutations } from '@dsh-claude-style/engine/bus'
import { requestFrame } from '@dsh-claude-style/engine/frame'
import type { HostSession } from '@dsh-claude-style/contracts/services'
import { conversationRetention, conversationSession, findConversationSession, observeSession, sessionById } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import { HISTORY_MOUNT } from '../../shared/chat-history'
import type { FeatureUi } from '../../core/feature'
import type manifest from './chat-history.manifest'
import { observeSendPress, sendPressRecent } from '../../shared/send-press'
import { installPanelSnapshot } from './panel-snapshot'

/** A slow open may reveal the host hint; layout has its own completion signal. */
const HINT_DELAY_MS = 150
/** A lost host pin must eventually give the reader control of the loaded rows. */
const LAYOUT_TIMEOUT_MS = 2000

/** ChatView mounts the column before open, then restores the saved position in
 * the layout effect of the first open commit. A running turn can already have
 * a status line in the loading commit, but has no transcript rows yet (D91). */
export function install(ctx: HostContext, ui: FeatureUi<typeof manifest>) {
  let column: HTMLElement | null = null
  let mountTimer = 0
  let stopLoading: (() => void) | undefined
  let stopLayout: (() => void) | undefined
  let cancelFrame: (() => void) | undefined

  // Per session generation: only the host keeps the detached DOM alive. A
  // prefetched session may be open without ever having laid out a row (D91).
  const ready = new WeakMap<HostSession, WeakRef<HTMLElement>>()
  const snapshot = installPanelSnapshot(HINT_DELAY_MS, () => !stopLoading && !cancelFrame, id => {
    const held = conversationRetention(ctx, id)
    // The pointer can leave between a trusted click and its replay. Hand over
    // a passive follow synchronously, while the row still owns it (D43).
    if (held.preloading) return true
    const session = sessionById(ctx, id)
    if (!held.recent || session?.getSnapshot?.().openState !== 'open') return false
    return ready.get(session)?.deref()?.isConnected === false
  })

  function clear() {
    window.clearTimeout(mountTimer)
    stopLoading?.()
    stopLayout?.()
    cancelFrame?.()
    stopLoading = stopLayout = cancelFrame = undefined
    column?.removeAttribute(HISTORY_MOUNT)
    column = null
  }

  function show() {
    clear()
    snapshot.release()
  }

  // The ordinary delivery of the mark follows the row, fold and header
  // subscriptions even when the bus splits a large mount across tasks (D40).
  const stopReady = subscribeMutations(document.body, { subtree: true, attributeFilter: [HISTORY_MOUNT] }, records => {
    const flow = column
    if (!flow || !records.some(record => record.target === flow)) return
    const phase = flow.getAttribute(HISTORY_MOUNT)
    if (phase !== 'layout' && phase !== 'native') return
    if (cancelFrame) return
    const afterLayout = () => {
      // Observe after the host pin and the stream baseline, before paint (D118).
      const scroll = followingScroller(flow)
      const landed = () => {
        if (scroll && followingScroller(flow) && tailGap(scroll) > 1) return
        const id = conversationSession()
        const session = id && sessionById(ctx, id)
        clear()
        snapshot.landed(flow, () => {
          if (session && session.getSnapshot?.().openState === 'open') ready.set(session, new WeakRef(flow))
        })
      }
      const stopSize = observeSize(scroll ? [flow, scroll] : flow, landed, { afterHost: true })
      // A reader can take over while a pin is pending. A follow change may
      // commit without another resize or scroll (D40).
      const stopFollow = scroll && subscribeMutations(scroll, { subtree: true, attributeFilter: [FOLLOWING_TAIL_ATTRIBUTE] }, () => {
        if (!followingScroller(flow)) show()
      })
      scroll?.addEventListener('scroll', landed, { passive: true })
      stopLayout = () => {
        stopSize()
        stopFollow?.()
        scroll?.removeEventListener('scroll', landed)
      }
    }
    cancelFrame = requestFrame({
      write() {
        if (ui.chatFold?.hasPendingWindow(flow)) cancelFrame = requestFrame({ write: afterLayout })
        else afterLayout()
      },
    })
  })

  const stopPress = observeSendPress(show)
  const stopSession = observeSession(id => {
    clear()
    snapshot.selected(id)
    const owner = findConversationSession()
    if (!id || !owner || sendPressRecent()) return snapshot.release()
    let showHint = false
    const mounted = () => {
      const flow = sessionColumn(owner)
      if (!flow) return
      if (column !== flow) column?.removeAttribute(HISTORY_MOUNT)
      column = flow
      const session = sessionById(ctx, id)
      const state = session?.getSnapshot?.().openState
      if (state === 'error') return show()
      if (flow.querySelector(`[${FLOW_KIND_ATTRIBUTE}]`) === null) {
        if (state === 'open' && !flow.textContent) return show()
        if (!showHint && !flow.hasAttribute(HISTORY_MOUNT)) flow.setAttribute(HISTORY_MOUNT, 'loading')
        return
      }
      window.clearTimeout(mountTimer)
      stopLoading?.()
      stopLoading = undefined
      const committed = state === 'open' && conversationRetention(ctx, id).mounted
      if (session && committed && ready.get(session)?.deref() === flow) {
        // The host restores this column in its layout effect. Keep the mount
        // signal for stream effects without hiding the restored panel (D118).
        flow.setAttribute(HISTORY_MOUNT, 'restored')
        snapshot.release()
        cancelFrame = requestFrame({ write: clear })
        return
      }
      mountTimer = window.setTimeout(show, LAYOUT_TIMEOUT_MS)
      // Without an old image, keep the host's first open commit visible while
      // the observers establish the streaming baseline (D91, D118).
      flow.setAttribute(HISTORY_MOUNT, committed && !snapshot.covering ? 'native' : 'layout')
    }
    mountTimer = window.setTimeout(() => {
      showHint = true
      column?.removeAttribute(HISTORY_MOUNT)
      snapshot.release()
    }, HINT_DELAY_MS)
    stopLoading = subscribeMutations(owner, { childList: true, subtree: true, beforePaint: true }, mounted)
    mounted()
  })
  return () => {
    stopSession()
    stopPress()
    stopReady()
    snapshot.dispose()
    clear()
  }
}
