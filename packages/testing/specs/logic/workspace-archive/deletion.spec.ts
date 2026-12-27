/**
 * @capability workspace-archive
 * @features workspace
 * @risk A missing registry during RC host startup must never enable direct removal of protected history.
 */
import { expect, test } from 'vitest'
import { legacyRuntime } from '@dsh-claude-style/contracts/runtime'
import { deletionConflict, deletionNotice } from '@dsh-claude-style/contracts/routes'

test('only an open handle on a legacy host calls for a restart', () => {
  expect(deletionNotice(undefined, 'session is open')).toBe('archiveDeleteOpen')
  expect(deletionNotice('WORKSPACE_SESSION_DELETE_GUARDED', '')).toBe('archiveDeleteProtected')
  expect(deletionNotice('WORKSPACE_ARCHIVED_SESSION_DELETE_REFUSED', '')).toBe('archiveDeleteConditions')
  expect(deletionNotice('WorkspaceSessionDeleteOriginError', '')).toBe('archiveDeleteConditions')
  expect(deletionNotice('SessionAlreadyOwnedError', '')).toBe('archiveDeleteBusy')
  expect(deletionNotice(undefined, 'HTTP 409')).toBe('archiveDeleteFailed')
})

test('only legacy hosts can delete directly when the managed archive operation is unavailable', () => {
  expect(legacyRuntime('0.4.0-alpha.1', false)).toBe(true)
  expect(legacyRuntime('0.4.0-alpha.1+desktop', false)).toBe(true)
  expect(legacyRuntime('0.4.0-rc.1', false)).toBe(false)
  expect(legacyRuntime('0.4.0', false)).toBe(false)
  expect(legacyRuntime('unknown', false)).toBe(false)
  expect(legacyRuntime(undefined, true)).toBe(false)
})

test('deletion vetoes and busy writers are conflicts; storage faults must still surface', () => {
  for (const code of ['WORKSPACE_SESSION_DELETE_GUARDED', 'WORKSPACE_ARCHIVED_SESSION_DELETE_REFUSED']) {
    expect(deletionConflict({ code })).toBe(code)
  }
  expect(deletionConflict({ name: 'SessionAlreadyOwnedError' })).toBe('SessionAlreadyOwnedError')
  expect(deletionConflict({ code: 'WORKSPACE_ARCHIVED_SESSION_DELETE_REFUSED', cause: new Error('release') })).toBeNull()
  expect(deletionConflict({ name: 'WorkspaceSessionDeleteFailedError' })).toBeNull()
  expect(deletionConflict(new Error('disk full'))).toBeNull()
  expect(deletionConflict(null)).toBeNull()
})
