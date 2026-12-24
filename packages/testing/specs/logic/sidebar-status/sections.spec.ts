/**
 * @capability sidebar-status
 * @features sidebar-status
 * @risk Dates drift across local midnight, or archived, nested and child rows inflate task totals.
 */
import { expect, test } from 'vitest'
import { taskDayCounts } from '@dsh-claude-style/client/pure'

const today = new Date(2026, 2, 10).getTime()
function task(path: string, ...sessionIds: string[]) {
  return { workspaceId: path, title: path, path, sessionIds, createdAt: new Date(2026, 2, 10, 0, 1).toISOString() }
}

test('only roots in the filtered task tree count, with the host calendar and independent task filter', () => {
  const tasks = [
    task('/20260310/a', 'first', 'second'), task('/20260310/a/inner', 'first-child'),
    task('/20260230/invalid'), task('/20260310/empty'), task('C:\\20260304\\mixed', 'archived', 'active'),
    task('/20260303/old', 'archived-old'), task('/20260309/yesterday', 'side'), task('/20260311/future', 'unknown'),
  ]
  const archived = new Set(['archived', 'archived-old', 'side'])
  const byId = Object.fromEntries([...archived].map(id => [id, { id, displayTitle: id, updatedAt: 1, origin: id === 'side' ? 'side' : 'session' }]))
  const view = { groupBy: 'flat', archivedFilter: 'only', archivedEmptyTasks: ['/20260310/empty'] } as const
  const counts = (archivedFilter: 'default' | 'only' | 'show', groupBy: 'workspace-tree' | 'workspace' = 'workspace-tree') =>
    Object.fromEntries(taskDayCounts(tasks, archived, today, { ...view, tasks: { archivedFilter, groupBy } }, byId))
  expect(counts('default')).toEqual({ '20260310': 2, '20260304': 1, '20260311': 1 })
  expect(counts('default', 'workspace')['20260310']).toBe(3)
  expect(counts('show')).toEqual({ '20260310': 3, '20260304': 1, '20260309': 1, '20260311': 1, earlier: 1 })
  expect(counts('only')).toEqual({ '20260304': 1, earlier: 1 })
  const blank = { ...byId.archived, blank: true }
  const archivedTasks = { ...view, tasks: { groupBy: 'workspace', archivedFilter: 'only' } } as const
  const selected = (current: string | null) => taskDayCounts(tasks, archived, today, archivedTasks, { archived: blank }, current)
  expect(selected(null).size).toBe(0)
  expect(selected('archived').get('20260304')).toBe(1)
})
