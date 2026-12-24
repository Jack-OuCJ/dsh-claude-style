import { watchChatMode } from '../../shared/chat-mode'
import { CHAT_FOLD_ATTR, PROCESS_ROWS_COLUMN } from '../../constants'
import { isChatFoldBusy } from './fold-glide-parts'
import { installChatFoldGlide } from './fold-glide'
import { createMessageFold } from './message-fold'
import { createProcessFold } from './process-fold'
import { createProcessSummary } from './process-summary'
import { createReasoningFold } from './reasoning-fold'
import { createReasoningStream } from './reasoning-stream'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { FeatureHandle } from '@dsh-claude-style/engine/scheduler'
import type { FeatureUi } from '../../core/feature'
import type manifest from './chat-fold.manifest'
import { prefsFromForm, subscribePrefs } from '../../core/prefs'

/** What the follow reads off the folding (ui.chatFold): whether a door is rolling. */
export interface ChatFoldHandle extends FeatureHandle {
  isBusy(): boolean
  hasPendingWindow(flow: Element): boolean
}

/** A single owner releases the previous summary and its pending frames before changing modes (D12, D40). */
export function install(_ctx: HostContext, ui: FeatureUi<typeof manifest>) {
  return watchChatMode(
    prefs => prefs.chatAnimations ? 'animated' : prefs.processRows === PROCESS_ROWS_COLUMN ? 'counts' : null,
    (mode, release) => {
      release.push(() => { delete ui.chatFold })
      if (mode === 'animated') return installFolds(ui, release)
      const summary = createProcessSummary(false)
      release.push(summary.stop)
      ui.chatFold = { isBusy: () => false, hasPendingWindow: () => false, onCopyChange: summary.rewrite }
    },
  )
}

function installFolds(ui: FeatureUi<typeof manifest>, release: (() => void)[]) {
  document.body.setAttribute(CHAT_FOLD_ATTR, '')
  release.push(() => document.body.removeAttribute(CHAT_FOLD_ATTR))
  const stream = createReasoningStream()
  release.push(stream.stop)
  let stopReasoning: (() => void) | null = null
  release.push(() => stopReasoning?.())
  const startReasoning = () => {
    // An automatic press needs the saved choice: the defaults holding until the
    // first form snapshot must not open a row whose stored choice is collapsed.
    if (stopReasoning !== null || !prefsFromForm()) return
    stopReasoning = createReasoningFold(rows => {
      for (const row of rows) stream.queueRow(row)
    })
  }
  startReasoning()
  release.push(subscribePrefs(startReasoning))
  release.push(createProcessFold())
  const summary = createProcessSummary()
  release.push(summary.stop)
  const messageFold = createMessageFold(() => ui.schedule?.())
  release.push(messageFold.stop)
  release.push(installChatFoldGlide())
  ui.chatFold = {
    isBusy: isChatFoldBusy,
    hasPendingWindow: stream.hasPendingWindow,
    measure: () => messageFold.measure(),
    sync: () => messageFold.sync(),
    // Assistant text cannot change a user bubble; structural and size changes
    // request their own full pass from message-fold's registries.
    skipOnContentOnly: true,
    onCopyChange: () => {
      summary.rewrite()
      stream.sync()
      messageFold.onCopyChange()
    },
    // A resize can change the text's line height (the content font delta), which
    // the window's own height is measured from, and it re-wraps a message's words.
    // A resize re-anchors whatever is open in the same frame: the width is read
    // in that frame's read phase, never in the write that follows. A scroll
    // leaves the width as it was, and the comparison below finds it unchanged.
    measureReposition: (reason) => {
      if (reason === 'resize') messageFold.measureColumn()
    },
    reposition: () => {
      stream.sync()
      messageFold.reposition()
    },
  }
}
