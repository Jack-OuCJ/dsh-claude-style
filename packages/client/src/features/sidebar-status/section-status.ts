import { NATIVE_SIDEBAR_SECTIONS_SELECTOR, SIDEBAR_SECTION_SELECTOR, SIDEBAR_WORKSPACE_HEADER_SELECTOR, TASK_DAY_SELECTOR, WORKSPACE_ROW_EXPANDED_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { ONGOING_INDICATOR_RING } from '@dsh-claude-style/contracts/prefs'
import type { HostSectionService, HostSectionView } from '@dsh-claude-style/contracts/workspace-sections'
import { observeMatches } from '@dsh-claude-style/engine/bus'
import { buildElement, writeTextInPlace } from '@dsh-claude-style/engine/dom'
import { currentSessionId, findHostMenuOf, hostSessions, hostSessionStatus, hostSnapshot, hostUiWorkspace, hostWorkspaceView, hostWorkspaces, type HostContext } from '@dsh-claude-style/engine/host'
import { PART_ATTR } from '../../constants'
import { readPrefs } from '../../core/prefs'
import { createIdentityMemo } from '../../shared/identity-memo'
import { createSourceFollow } from '../../shared/source-follow'
import { WorkspaceRunningMark } from './group-mark'
import { archivedTasksOnly, ringMembership, taskDayCounts } from './section-model'

const SECTION = `${NATIVE_SIDEBAR_SECTIONS_SELECTOR} > ${SIDEBAR_SECTION_SELECTOR}`

export function createSectionStatus(ctx: HostContext, schedule: () => void) {
  const days = observeMatches<HTMLElement>(`${SECTION} ${TASK_DAY_SELECTOR} > button`, schedule)
  const headers = observeMatches<HTMLElement>(`${SECTION} > ${SIDEBAR_WORKSPACE_HEADER_SELECTOR}`, schedule)
  const sources = createSourceFollow(schedule)
  const dates = createIdentityMemo<ReadonlyMap<string, number>>()
  const running = createIdentityMemo<boolean>()
  const labels = new Map<string, HTMLSpanElement>()
  let counts: ReadonlyMap<string, number> | undefined
  let wanted: HTMLElement | undefined
  let mark: WorkspaceRunningMark | undefined

  function release() {
    sources.release()
    dates.clear()
    running.clear()
  }

  function measure() {
    counts = undefined
    wanted = undefined
    // The legacy header part is shared by all native sections (D3).
    const header = readPrefs().ongoingIndicator === ONGOING_INDICATOR_RING && headers.all().find(row =>
      row.parentElement?.dataset.sidebarSection === 'projects' && !row.parentElement.hidden
      && row.querySelector(':scope > button')?.getAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE) === 'false')
    const showDays = days.all().length > 0
    if (!header && !showDays) return release()
    const owner: HostSectionService | null = hostUiWorkspace(ctx)
    const classify = owner?.sectionForWorkspace
    if (!classify) return release()
    const workspaces = hostWorkspaces(ctx)?.list
    const sessions = hostSessions(ctx)?.list
    const store = hostWorkspaceView(ctx)
    const live = header ? hostSessionStatus(ctx) : null
    sources.follow([workspaces, sessions, store, live])
    const inventory = hostSnapshot(workspaces)
    const list = hostSnapshot(sessions)
    const view: HostSectionView | undefined = store?.getSnapshot()
    if (!inventory || inventory.phase === 'pending' || !view || !list) return
    const current = currentSessionId(ctx)
    if (showDays) {
      const today = new Date().setHours(0, 0, 0, 0)
      const only = archivedTasksOnly(view)
      counts = dates.get([inventory, classify, today, view.tasks, view.archivedEmptyTasks, only && list.byId, only && current], () =>
        taskDayCounts(inventory.items.filter(item => classify(item) === 'tasks'), new Set(inventory.archivedSessionIds), today, view, list.byId, current))
    }
    if (header && view.groupBy !== 'flat' && list.phase !== 'pending') {
      // The view menu lives in a portal and the button loses focus as it opens (D3).
      const trigger = header.querySelector(`:scope > [${PART_ATTR}~="section-actions"] button`)
      if (findHostMenuOf(trigger)) return
      const status = hostSnapshot(live)
      if (running.get([inventory, classify, view.archivedFilter, list, current, status], () => {
        const active = ringMembership(inventory, list, current, status)
        return inventory.items.some(item => classify(item) === 'projects' && item.sessionIds.some(id => active(id, view.archivedFilter)))
      })) wanted = header
    } else running.clear()
  }

  function sync() {
    if (mark && mark.row !== wanted) {
      mark.dispose()
      mark = undefined
    }
    if (wanted?.isConnected) {
      mark ??= new WorkspaceRunningMark(wanted)
      mark.update(true, ONGOING_INDICATOR_RING)
    }
    const remaining = new Set(labels.keys())
    for (const button of days.all()) {
      const key = button.parentElement?.dataset.taskDay
      if (!key) continue
      const count = counts?.get(key)
      if (!count) continue
      remaining.delete(key)
      let label = labels.get(key)
      if (!label) {
        label = buildElement('span', 'dsh-claude-task-count')
        labels.set(key, label)
      }
      writeTextInPlace(label, String(count))
      if (label.parentElement !== button) button.append(label)
    }
    for (const key of remaining) {
      labels.get(key)?.remove()
      labels.delete(key)
    }
  }

  function dispose() {
    release()
    days.release()
    headers.release()
    mark?.dispose()
    mark = wanted = counts = undefined
    for (const label of labels.values()) label.remove()
    labels.clear()
  }
  return { measure, sync, dispose }
}
