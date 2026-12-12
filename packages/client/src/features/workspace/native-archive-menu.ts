import { isNonPrimarySessionOrigin } from '@dsh-claude-style/contracts/services'
import { hostSessions, hostWorkspaceView, hostWorkspaces, nativeSidebarSessionRow, registerSessionMenu } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import { copy } from './copy'

/** Restore the legacy archive's delete action in the native archived-only sidebar (D43). */
export function installNativeArchiveMenu(ctx: HostContext, remove: (sessionId: string) => void) {
  let active = true
  const archived = (id: string) => {
    if (!active || hostWorkspaceView(ctx)?.getSnapshot().archivedFilter !== 'only') return false
    const workspaces = hostWorkspaces(ctx)?.list.getSnapshot()
    if (workspaces === undefined || workspaces.phase === 'pending' || !workspaces.archivedSessionIds?.includes(id)) return false
    const summary = hostSessions(ctx)?.list.getSnapshot().byId?.[id]
    // The legacy archive excludes child/side sessions; native menus also omit blank rows.
    return summary != null && summary.blank !== true && !isNonPrimarySessionOrigin(summary.origin)
  }

  const fiber = registerSessionMenu(ctx, {
    id: 'dsh-claude-style.workspace.delete-archived',
    target: 'session',
    order: 650,
    resolve({ sessionId }, signal) {
      // The native gesture and ellipsis both focus their opener before resolving
      // the menu. Capturing that row excludes other surfaces using the same target.
      if (signal.aborted || !archived(sessionId)) return []
      const row = nativeSidebarSessionRow(document.activeElement, sessionId)
      if (row === null) return []
      return [{
        id: 'delete',
        label: copy('archiveDelete'),
        danger: true,
        separatorBefore: true,
        afterContent: true,
        run() {
          // Selection disposes the native menu before invoking its callback.
          // Recheck the captured row and current archive state, not menu focus.
          if (nativeSidebarSessionRow(row, sessionId) === row && archived(sessionId)) remove(sessionId)
        },
      }]
    },
  })
  return () => {
    active = false
    fiber?.dispose()
  }
}
