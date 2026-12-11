import { hostSessions, hostSnapshot } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { AttentionChange } from '../../shared/attention'
import { createNotificationDisplay, notificationPermission } from './display'
import { readNotificationReply } from './reply'

/** Resolve the content for the winner of the batch. Focus or teardown also cancels reads in flight. */
export function createNotificationDelivery(ctx: HostContext, background: () => boolean) {
  const display = createNotificationDisplay()
  const pending = new Map<string, AbortController>()
  return {
    async deliver(change: AttentionChange) {
      if (!background()) return
      const { sessionId } = change
      pending.get(sessionId)?.abort()
      pending.delete(sessionId)
      const show = (reply?: string) => {
        const title = hostSnapshot(hostSessions(ctx)?.list)?.byId[sessionId]?.title
        return display.show(change, title, reply)
      }
      if (change.event === 'permission' || notificationPermission() !== 'granted') return show()

      const controller = new AbortController()
      pending.set(sessionId, controller)
      let reply: string | undefined
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(2_000)])
        reply = await readNotificationReply(ctx, sessionId, signal)
      } catch {
        // A failed history read must not prevent the original completion cue (D12).
        if (!controller.signal.aborted) console.warn('Could not read the system notification reply; showing the default notice.')
      } finally {
        if (pending.get(sessionId) === controller) pending.delete(sessionId)
      }
      if (!controller.signal.aborted && background()) return show(reply)
    },
    clear() {
      for (const controller of pending.values()) controller.abort()
      pending.clear()
      display.clear()
    },
  }
}
