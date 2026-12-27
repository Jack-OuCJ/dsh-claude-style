/**
 * @capability session-panel
 * @features session-panel
 * @risk Opening a remote output on the local machine can show an unrelated file with the same name.
 */
import { expect, test } from 'vitest'
import { hostFileAddress } from '@dsh-claude-style/engine/host'

test('output addresses follow the execution host and preserve encoded path characters', () => {
  const remote = { id: 'ssh:build host', cwd: '/project' }
  expect(hostFileAddress('s', '/local', 'draft #1.md', remote))
    .toBe('dsh-resource://file/session/s//project/draft%20%231.md?host=ssh%3Abuild%20host')
  expect(hostFileAddress('s', '/local', '/report.md', remote))
    .toBe('dsh-resource://file/session/s//report.md?host=ssh%3Abuild%20host')
  expect(hostFileAddress('s', '/local', 'draft #1.md', null))
    .toBe('dsh-resource://file/session/s//local/draft%20%231.md')
  expect(() => hostFileAddress('s', '/local', 'draft.md', { cwd: '/project' })).toThrow()
})
