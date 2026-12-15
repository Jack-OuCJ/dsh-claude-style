import { SESSION_ROW_SELECTOR, SIDEBAR_SLOT_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { conversationSession, findConversationSession, sidebarSessionId } from '@dsh-claude-style/engine/host'
import { requestFrame } from '@dsh-claude-style/engine/frame'

// Scoped transitions leave the sidebar live and never copy transcript nodes
// into the host's selectors, observer bus or accessibility tree (D40, D43).
interface SnapshotScope extends HTMLElement {
  startViewTransition(update: () => void): ViewTransition & { waitUntil(done: Promise<void>): void }
  activeViewTransition?: ViewTransition | null
}

const SNAPSHOT = 'data-dsh-claude-history-panel'

// Allow the host's viewport activation and grammar commit to paint. Plain
// text and unknown grammars can stay plain, so stop after those two render
// opportunities even if none of the visible code changed (D40, D43).
function waitForCode(column: HTMLElement, ready: () => void) {
  const plain = column.querySelectorAll('[data-dsh-claude-part~="fence-seat"] pre > code:not(:has(*))')
  if (!plain.length) return ready()
  const observer = new IntersectionObserver(entries => {
    observer.disconnect()
    const visible = entries.filter(entry => entry.isIntersecting).map(entry => entry.target)
    const complete = () => visible.every(code => !code.isConnected || code.firstElementChild)
    if (complete()) return ready()
    stop = requestFrame({ write() {
      if (complete()) ready()
      else stop = requestFrame({ write: ready })
    } })
  })
  let stop: (() => void) | undefined
  for (const code of plain) observer.observe(code)
  return () => {
    observer.disconnect()
    observer.takeRecords()
    stop?.()
  }
}

interface Selection {
  id: string
  row: HTMLElement
  captured: boolean
  release(): void
}

export function installPanelSnapshot(hintDelay: number, panelReady: () => boolean) {
  let current: Selection | null = null
  let timer = 0
  let stopCode: (() => void) | void

  function release() {
    window.clearTimeout(timer)
    stopCode?.()
    stopCode = undefined
    current?.release()
    current = null
  }

  // A row may decline navigation (for example, an archived session). Once
  // selected, only the history mount owns the hint and layout boundaries.
  function awaitSelection() {
    window.clearTimeout(timer)
    timer = window.setTimeout(release, hintDelay)
  }

  function onClick(event: MouseEvent) {
    if (!event.isTrusted || event.defaultPrevented || event.detail < 1 || event.button !== 0 ||
        event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return
    const target = event.target
    if (!(target instanceof Element) || target.closest('button, a, input, [role="button"], [data-dsh-claude-part~="row-actions"]')) return
    const row = target.closest<HTMLElement>(SESSION_ROW_SELECTOR)
    if (!row?.closest(SIDEBAR_SLOT_SELECTOR)) return
    const id = sidebarSessionId(row)
    const panel = findConversationSession()?.closest<SnapshotScope>('[data-dsh-claude-part~="center-column"]')
    if (!id || !panel?.startViewTransition || !('waitUntil' in ViewTransition.prototype)) return
    if (id === conversationSession()) {
      if (!current?.captured) release()
      return
    }
    // Reuse the same image across rapid selections. Never capture a panel
    // that is still being measured (D91).
    if (current) {
      stopCode?.()
      stopCode = undefined
      current.id = id
      current.row = row
      if (current.captured) awaitSelection()
      else event.stopPropagation()
      return
    }
    // A keyboard navigation in progress has no complete image to capture;
    // let the new click reach the host before the old hint can expire.
    if (!panelReady() || panel.activeViewTransition || document.activeViewTransition) return
    const held = Promise.withResolvers<void>()
    panel.setAttribute(SNAPSHOT, '')
    // Capture runs after the click task. Let the row perform its own action
    // once the image is saved, before the host replaces the old panel (D43).
    const transition = panel.startViewTransition(() => {
      if (current !== pending) return
      pending.captured = true
      const next = pending.row
      if (sidebarSessionId(next) !== pending.id) return release()
      awaitSelection()
      next.click()
    })
    event.stopPropagation()
    const pending: Selection = {
      id, row, captured: false,
      release() {
        held.resolve()
        transition.skipTransition()
        panel.removeAttribute(SNAPSHOT)
      },
    }
    current = pending
    transition.waitUntil(held.promise)
    // A fast mount can finish before ready; skipping then rejects ready with
    // AbortError. The browser still runs the update callback before finished.
    void transition.ready.catch(error => {
      if (error.name !== 'AbortError') reportError(error)
    })
    void transition.finished.then(() => { if (current === pending) release() })
  }

  document.addEventListener('click', onClick, true)
  return {
    release,
    landed(column: HTMLElement) {
      if (current?.id === conversationSession()) stopCode = waitForCode(column, release)
    },
    selected(id: string | null) {
      if (!current) return
      if (id !== current.id) return release()
      window.clearTimeout(timer)
    },
    dispose() {
      document.removeEventListener('click', onClick, true)
      release()
    },
  }
}
