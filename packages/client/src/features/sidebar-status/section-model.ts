import { isNonPrimarySessionOrigin, type HostArchivedFilter, type HostSessionListSnapshot, type HostSessionStatusSnapshot, type HostSessionSummary, type HostWorkspaceListSnapshot } from '@dsh-claude-style/contracts/services'
import type { HostSectionService, HostSectionView, SectionWorkspace } from '@dsh-claude-style/contracts/workspace-sections'
import { hostSubagentsOf } from '@dsh-claude-style/engine/host'
import { folderPath, markAncestors, owningParent } from './running-groups'

function calendarKey(instant: number, offset = 0) {
  const date = new Date(instant)
  date.setDate(date.getDate() + offset)
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`
}

/** ui-workspace/task-days: an immediate date directory wins over local creation time (D3). */
function workspaceDay(workspace: SectionWorkspace) {
  const parent = folderPath(workspace.path).split(/\/+/).at(-2)
  if (parent && /^\d{8}$/.test(parent)) {
    const iso = `${parent.slice(0, 4)}-${parent.slice(4, 6)}-${parent.slice(6)}`
    const time = Date.parse(iso)
    if (Number.isFinite(time) && new Date(time).toISOString().startsWith(iso)) return parent
  }
  const created = Date.parse(workspace.createdAt ?? '')
  return Number.isFinite(created) ? calendarKey(created) : null
}

function primary(summary: HostSessionSummary | undefined, current: string | null) {
  return !!summary && !isNonPrimarySessionOrigin(summary.origin) && (!summary.blank || summary.id === current)
}

export function archivedTasksOnly(view: HostSectionView) {
  return view.tasks?.archivedFilter === 'only'
}

function dayBucket(workspace: SectionWorkspace, cutoff: string) {
  const date = workspaceDay(workspace)
  return date && date < cutoff ? 'earlier' : date
}

/** Default visibility uses raw membership even before summaries arrive; only-archived requires a rendered member (D3). */
export function taskDayCounts(tasks: readonly SectionWorkspace[], archived: ReadonlySet<string>, today: number,
  view: HostSectionView, byId: Record<string, HostSessionSummary>, current: string | null = null) {
  const counts = new Map<string, number>()
  if (view.tasks?.groupBy === 'flat') return counts
  const filter = view.tasks?.archivedFilter ?? 'default'
  const only = archivedTasksOnly(view)
  const empty = new Set(view.archivedEmptyTasks)
  const cutoff = calendarKey(today, -6)
  const paths = new Map<string, string[]>()
  for (const workspace of tasks) {
    const ids = workspace.sessionIds
    if (filter === 'default' && (ids.length ? ids.every(id => archived.has(id)) : empty.has(workspace.workspaceId))) continue
    if (only && !ids.some(id => archived.has(id) && primary(byId[id], current))) continue
    const key = dayBucket(workspace, cutoff)
    if (!key) continue
    const bucket = paths.get(key)
    if (bucket) bucket.push(workspace.path)
    else paths.set(key, [workspace.path])
  }
  for (const [key, bucket] of paths) {
    const roots = view.tasks?.groupBy === 'workspace-tree' ? bucket.filter(path => owningParent(path, bucket) === undefined) : bucket
    counts.set(key, roots.length)
  }
  return counts
}

/** ui-workspace/tree counts only direct catalog children. Pin and archive filters apply to their visible parent (D3, D43). */
export function ringMembership(inventory: HostWorkspaceListSnapshot, list: HostSessionListSnapshot,
  current: string | null, status: HostSessionStatusSnapshot | null) {
  const archived = new Set(inventory.archivedSessionIds)
  const pins = new Set(inventory.pinnedSessionIds)
  const running = (id: string) => status?.get(id)?.running ?? list.byId[id]?.running
  return (id: string, filter: HostArchivedFilter = 'default', childrenOnly = false) => {
    const summary = list.byId[id]
    if (!primary(summary, current)) return false
    if (archived.has(id) ? filter === 'default' : filter === 'only' || pins.has(id) && !summary.blank) return false
    return (!childrenOnly && running(id)) || hostSubagentsOf(id, list).some(child => running(child.id))
  }
}

/** Native workspace flags already cover the primary sessions. Fold their children within each independent host tree. */
export function childRings(items: readonly SectionWorkspace[], classify: NonNullable<HostSectionService['sectionForWorkspace']>,
  view: HostSectionView, today: number, active: ReturnType<typeof ringMembership>) {
  const cutoff = calendarKey(today, -6)
  const trees = new Map<string, SectionWorkspace[]>()
  const marked = new Set<string>()
  for (const item of items) {
    const task = classify(item) === 'tasks'
    const settings = task ? view.tasks : view
    if (settings?.groupBy === 'flat') continue
    if (item.sessionIds.some(id => active(id, settings?.archivedFilter, true))) marked.add(item.workspaceId)
    if (settings?.groupBy !== 'workspace-tree') continue
    const key = task ? dayBucket(item, cutoff) : 'projects'
    if (!key) continue
    const tree = trees.get(key)
    if (tree) tree.push(item)
    else trees.set(key, [item])
  }
  for (const rows of trees.values()) markAncestors(rows, marked)
  return marked
}
