import { buildElement } from '@dsh-claude-style/engine/dom'
import { copy } from './copy'
import type { RecentModel } from './level-one'
import { removeRecentModel, restoreRecentModel } from './recent-models'

/** Keep Undo outside the scrolling list, reachable even with long quick-provider groups. */
export function createRecentActions(options: {
  body(): HTMLElement | null
  footer(): HTMLElement | null
  refresh(): void
  position(): void
}) {
  let notice: HTMLElement | null = null
  let expiry: ReturnType<typeof setTimeout> | undefined

  function clear() {
    clearTimeout(expiry)
    notice?.remove()
    notice = null
  }

  function refreshAndFocus(index: number) {
    options.refresh()
    const rows = options.body()?.querySelectorAll<HTMLButtonElement>('.dsh-claude-model-recent .dsh-claude-model-option')
    const neighbour = rows?.[Math.min(index, rows.length - 1)]
    const more = options.footer()?.querySelector<HTMLButtonElement>('.dsh-claude-model-cell')
    const target = neighbour ?? more ?? options.body()?.querySelector<HTMLButtonElement>('button:enabled')
    target?.focus()
  }

  function remove(item: RecentModel, name: string, visibleIndex: number) {
    const index = removeRecentModel(item)
    if (index < 0) {
      // Another window already removed this row. Reconcile the open menu
      // without offering Undo for a change made elsewhere.
      refreshAndFocus(visibleIndex)
      return
    }
    clear()
    const message = buildElement('span', 'dsh-claude-model-removed', copy('removedRecent', { model: name }))
    message.setAttribute('role', 'status')
    const undo = buildElement('button', 'dsh-claude-model-undo', copy('undoRecent'))
    undo.type = 'button'
    undo.setAttribute('role', 'menuitem')
    undo.addEventListener('click', event => {
      event.stopPropagation()
      clear()
      restoreRecentModel(item, index)
      refreshAndFocus(visibleIndex)
    })
    notice = buildElement('div', 'dsh-claude-model-notice')
    notice.append(message, undo)
    refreshAndFocus(visibleIndex)
    function expire() {
      if (notice?.matches(':focus-within, :hover')) {
        expiry = setTimeout(expire, 6000)
        return
      }
      clear()
      options.position()
    }
    expiry = setTimeout(expire, 6000)
  }

  return {
    remove,
    clear,
    layout() {
      if (notice) options.footer()?.prepend(notice)
    },
  }
}
