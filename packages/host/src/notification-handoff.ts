import type { HostConfigEditor } from './host-services.js'
import { NOTIFICATION_HANDOFF } from '@dsh-claude-style/contracts/package'
import { clampPrefs } from '@dsh-claude-style/contracts/prefs'
import { readField, type DshContext, type HostConfigSource } from '@dsh-claude-style/engine/node/dsh'

/** dsh-notifications calls retire only after storing the imported preferences. */
export function registerNotificationHandoff(ctx: DshContext, config: HostConfigSource) {
  function read() {
    const { systemNotifications, soundCues, notificationsRetired } = clampPrefs({
      systemNotifications: readField(ctx, config, 'systemNotifications'),
      soundCues: readField(ctx, config, 'soundCues'),
      notificationsRetired: readField(ctx, config, 'notificationsRetired'),
    })
    return { systemNotifications, soundCues, retired: notificationsRetired }
  }

  ctx.provide?.(NOTIFICATION_HANDOFF, {
    read,
    async retire() {
      if (read().retired) return
      const entry = ctx.fiber?.entry
      const editor = ctx.get('configEditor') as HostConfigEditor | null | undefined
      if (!entry || typeof editor?.edit !== 'function') throw new Error('Cannot save the notification handoff in this profile')
      // The editor reconciles the same volatile fields the page observes (D75).
      // A refused edit must reach the importer so it can leave the old delivery active.
      await editor.edit(entry, current => ({ ...current, notificationsRetired: true }))
    },
  })
}
