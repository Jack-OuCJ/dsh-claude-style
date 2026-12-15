import { FLOW_KIND_ATTRIBUTE, FOLLOWING_TAIL_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { sessionColumn, followingScroller, tailGap } from '@dsh-claude-style/engine/chat-dom'
import { observeSize, subscribeMutations } from '@dsh-claude-style/engine/bus'
import { requestFrame } from '@dsh-claude-style/engine/frame'
import { findConversationSession, observeSession, sessionById } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import { HISTORY_MOUNT } from '../../shared/chat-history'
import type { FeatureUi } from '../../core/feature'
import type manifest from './chat-history.manifest'
import { observeSendPress, sendPressRecent } from '../../shared/send-press'

/** Only the host's loading hint waits this long. */
const HINT_DELAY_MS = 150

/** ChatView mounts the column before open, then restores the saved position in
 * the layout effect of the first open commit. A running turn can already have
 * a status line in the loading commit, but has no transcript rows yet (D91). */
export function install(ctx: HostContext, ui: FeatureUi<typeof manifest>) {
  let column: HTMLElement | null = null
  let hintTimer = 0
  let stopLoading: (() => void) | undefined
  let stopLayout: (() => void) | undefined
  let cancelFrame: (() => void) | undefined

  function clear() {
    window.clearTimeout(hintTimer)
    stopLoading?.()
    stopLayout?.()
    cancelFrame?.()
    stopLoading = stopLayout = cancelFrame = undefined
    column?.removeAttribute(HISTORY_MOUNT)
    column = null
  }

  // The ordinary delivery of the mark follows the row, fold and header
  // subscriptions even when the bus splits a large mount across tasks (D40).
  const stopReady = subscribeMutations(document.body, { subtree: true, attributeFilter: [HISTORY_MOUNT] }, records => {
    const flow = column
    if (!flow || flow.getAttribute(HISTORY_MOUNT) !== 'layout' || !records.some(record => record.target === flow)) return
    if (cancelFrame) return
    const afterLayout = () => {
      // Observe after the host pin and the stream baseline, before paint (D95).
      const scroll = followingScroller(flow)
      const landed = () => {
        if (!scroll || !followingScroller(flow) || tailGap(scroll) <= 1) clear()
      }
      const stopSize = observeSize(scroll ? [flow, scroll] : flow, landed, { afterHost: true })
      // A reader can take over while a pin is pending. A follow change may
      // commit without another resize or scroll (D40).
      const stopFollow = scroll && subscribeMutations(scroll, { subtree: true, attributeFilter: [FOLLOWING_TAIL_ATTRIBUTE] }, () => {
        if (!followingScroller(flow)) clear()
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

  const stopPress = observeSendPress(clear)
  const stopSession = observeSession(id => {
    clear()
    const owner = findConversationSession()
    if (!id || !owner || sendPressRecent()) return
    let showHint = false
    const mounted = () => {
      const flow = sessionColumn(owner)
      if (!flow) return
      if (column !== flow) column?.removeAttribute(HISTORY_MOUNT)
      column = flow
      const state = sessionById(ctx, id)?.getSnapshot?.().openState
      if (state === 'error') return clear()
      if (flow.querySelector(`[${FLOW_KIND_ATTRIBUTE}]`) === null) {
        if (state === 'open' && !flow.textContent) return clear()
        if (!showHint && !flow.hasAttribute(HISTORY_MOUNT)) flow.setAttribute(HISTORY_MOUNT, 'loading')
        return
      }
      window.clearTimeout(hintTimer)
      stopLoading?.()
      stopLoading = undefined
      flow.setAttribute(HISTORY_MOUNT, 'layout')
    }
    hintTimer = window.setTimeout(() => {
      showHint = true
      column?.removeAttribute(HISTORY_MOUNT)
    }, HINT_DELAY_MS)
    stopLoading = subscribeMutations(owner, { childList: true, subtree: true, beforePaint: true }, mounted)
    mounted()
  })
  return () => {
    stopSession()
    stopPress()
    stopReady()
    clear()
  }
}
