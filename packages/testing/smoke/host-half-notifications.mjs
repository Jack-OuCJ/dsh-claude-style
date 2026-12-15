import assert from 'node:assert/strict'
import { fakeHost } from './host-harness.mjs'

/** Exercise the service dsh-notifications uses, including a refused profile edit and a fresh application. */
export async function hostNotificationHandoff(mod) {
  let stored = { systemNotifications: false, soundCues: 'soft', username: 'Reader' }
  let writable = false
  function start() {
    const config = mod.Config({ ...stored })
    const host = fakeHost(mod, {
      config,
      configEditor: {
        async edit(entry, change) {
          assert.equal(entry, host.ctx.fiber.entry)
          if (!writable) throw new Error('Profile is read-only')
          stored = change(stored)
          Object.assign(config, mod.Config({ ...stored }))
        },
      },
    })
    const service = host.ctx.get('claudeStyleNotifications')
    assert.ok(service, 'the theme offers its notification preferences for handoff')
    return { service, dispose: host.dispose }
  }
  const first = start()
  const original = { systemNotifications: false, soundCues: 'soft', retired: false }
  assert.deepEqual(first.service.read(), original)
  await assert.rejects(first.service.retire(), /read-only/)
  assert.deepEqual(first.service.read(), original)
  writable = true
  await first.service.retire()
  assert.equal(stored.username, 'Reader')
  first.dispose()

  const restarted = start()
  writable = false
  await restarted.service.retire()
  assert.deepEqual(restarted.service.read(), { ...original, retired: true })
  restarted.dispose()
}
