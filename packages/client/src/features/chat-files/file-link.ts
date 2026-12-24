import * as React from 'react'
import type { HostFileLinkOwner } from '@dsh-claude-style/contracts/file-link'
import type { HostSlotsService } from '@dsh-claude-style/contracts/services'
import { hostFilePathResolver } from '@dsh-claude-style/engine/host'
import { CHAT_FILE_SEAT } from './file-row-model'

type MenuTrigger = Pick<React.HTMLAttributes<HTMLElement>, 'onContextMenu' | 'onKeyDown'>

export interface FileLinkOwner extends HostFileLinkOwner<MenuTrigger> {
  filePathResolver?: () => ReturnType<typeof hostFilePathResolver>
}

/** The renderer caches each session's injection. Look up the native seat at gesture time so a
 * late registration or a toolview reload cannot leave the link bound to a retired seat (D43). */
export function fileLinkInject(slots: HostSlotsService, key: string) {
  return (sessionId?: string) => ({
    filePathResolver: () => sessionId ? hostFilePathResolver(slots, CHAT_FILE_SEAT, key, sessionId) : undefined,
  })
}

/** One hook per originating row, even when another row renders its link. */
export function useFileLink({ openFile, sessionId, filePathResolver, useContextMenu }: FileLinkOwner) {
  const getTriggerProps = useContextMenu?.().getTriggerProps
  return React.useMemo(() => ({ openFile, sessionId, filePathResolver, getTriggerProps }),
    [openFile, sessionId, filePathResolver, getTriggerProps])
}

export function fileLinkProps(link: ReturnType<typeof useFileLink>, path: string, offset?: unknown) {
  const { openFile, sessionId, filePathResolver, getTriggerProps } = link
  const location = typeof offset === 'number' && Number.isInteger(offset) && offset >= 1 ? { line: offset } : undefined

  function menu() {
    if (!sessionId || !getTriggerProps) return
    const resolveFilePath = filePathResolver?.()
    if (!resolveFilePath) return
    return getTriggerProps(() => ({ kind: 'file', value: { sessionId, path: resolveFilePath(path), ...location } }))
  }

  return {
    onClick(event: React.MouseEvent<HTMLButtonElement>) {
      event.stopPropagation()
      if (location) openFile(path, location)
      else openFile(path)
    },
    onContextMenu(event: React.MouseEvent<HTMLButtonElement>) {
      menu()?.onContextMenu?.(event)
    },
    onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
      // DisclosureRow would prevent the button's native activation and toggle the row.
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
      else menu()?.onKeyDown?.(event)
    },
  }
}
