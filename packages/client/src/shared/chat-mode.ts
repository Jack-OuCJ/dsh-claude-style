import { notifyAll } from '@dsh-claude-style/engine/notify'
import { readPrefs, subscribePrefs } from '../core/prefs'

/** Column layout and chat animation preferences can independently own a
 * feature. Release the previous mode before claiming any new resources, and
 * unwind partial registration if a later seat or subscription fails (D12). */
export function watchChatMode<Mode extends string>(
  select: (prefs: ReturnType<typeof readPrefs>) => Mode | null,
  install: (mode: Mode, release: (() => void)[]) => void,
) {
  let current: Mode | null = null
  const release: (() => void)[] = []
  const clear = () => {
    current = null
    notifyAll(release.splice(0))
  }
  const sync = () => {
    const next = select(readPrefs())
    if (next === current) return
    clear()
    if (next === null) return
    try {
      install(next, release)
      current = next
    } finally {
      if (current !== next) clear()
    }
  }
  const owned = [subscribePrefs(sync), clear]
  const stop = () => notifyAll(owned.splice(0))
  try {
    sync()
    return stop
  } catch (error) {
    // The caller has not received the preference unsubscriber yet.
    stop()
    throw error
  }
}
