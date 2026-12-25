/**
 * @capability sidebar-status
 * @features sidebar-status
 * @risk Folded native sections lose their task counts or report sessions from a different section.
 */
import { expect, test } from 'vitest'
import { adoptPrefs, clearPrefsAttributes, installSidebarStatus } from '@dsh-claude-style/client/mechanisms'
import { NATIVE_SIDEBAR_SECTIONS_SELECTOR, SESSION_ROW_KEY_ATTRIBUTE, SIDEBAR_SECTION_SELECTOR, SIDEBAR_SLOT_SELECTOR, SIDEBAR_WORKSPACE_HEADER_SELECTOR, TASK_DAY_SELECTOR, WORKSPACE_ROW_EXPANDED_ATTRIBUTE, WORKSPACE_ROW_RUNNING_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { clampPrefs } from '@dsh-claude-style/contracts/prefs'
import type { HostWorkspaceListSnapshot } from '@dsh-claude-style/contracts/services'
import type { HostSectionView } from '@dsh-claude-style/contracts/workspace-sections'
import { attach, hostAttribute, primaryHostSelector } from '../../fixtures/host-markup'
import { createSource } from '../../fixtures/slot-host'
import { surfaceSelector } from '../../fixtures/surface'
import { PART, removeAfterTest } from './fixture'

const COUNT = surfaceSelector('sidebar-status.task-count')

function sidebar(projectRow?: HTMLElement, sharedHeaders = false) {
  const slot = attach(document.body, SIDEBAR_SLOT_SELECTOR)
  removeAfterTest(slot)
  const root = document.createElement('div')
  root.setAttribute(PART, 'sidebar-root')
  slot.append(root)
  const sections = attach(root, NATIVE_SIDEBAR_SECTIONS_SELECTOR)
  const shared = `[${PART}~="section-header"]`
  const projects = attach(sections, SIDEBAR_SECTION_SELECTOR, 'projects')
  const header = attach(projects, sharedHeaders ? shared : primaryHostSelector(SIDEBAR_WORKSPACE_HEADER_SELECTOR))
  const fold = document.createElement('button')
  fold.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, String(!!projectRow))
  header.append(fold)
  if (projectRow) projects.append(projectRow)
  const tasks = attach(sections, SIDEBAR_SECTION_SELECTOR, 'tasks')
  if (sharedHeaders) {
    const recent = attach(sections, SIDEBAR_SECTION_SELECTOR, 'recent')
    sections.prepend(tasks, recent)
    for (const section of [tasks, recent]) {
      const button = attach(attach(section, shared), 'button')
      button.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'false')
    }
  }
  const day = attach(tasks, TASK_DAY_SELECTOR, 'earlier')
  const toggle = document.createElement('button')
  toggle.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'false')
  toggle.append('Earlier')
  day.append(toggle)

  const workspaces = createSource<HostWorkspaceListSnapshot>({
    phase: 'ready', archivedSessionIds: ['old'], items: [
      { workspaceId: 'first', title: 'task one', path: '/20000101/first', sessionIds: ['a', 'b'] },
      { workspaceId: 'second', title: 'task two', path: '/20000101/second', sessionIds: ['old'] },
      { workspaceId: 'project', title: 'project', path: '/20000101/project', sessionIds: ['p', 'q'] },
    ],
  })
  const ids = ['a', 'b', 'old', 'p', 'q']
  const sessions = createSource({
    phase: 'ready', ids, byId: Object.fromEntries(ids.map(id => [id, { id }])),
    projectionsBySession: {} as Record<string, { values: { subagentCatalog: { id: string }[] } }>,
  })
  const status = createSource(new Map<string, { running: boolean }>())
  const view = {
    ...createSource<HostSectionView>({ groupBy: 'workspace' }),
    actions: { setGroupBy() {}, setArchivedFilter() {} },
  }
  const services: Record<string, unknown> = {
    uiWorkspace: { sectionForWorkspace: ({ title }: { title: string }) => title === 'project' ? 'projects' : 'tasks' },
    sessions: { list: sessions }, workspaces: { list: workspaces }, uiSession: { sessionStatus: status },
    slots: { entries: (key: string) => key === 'sidebar.workspaces' ? [{ store: { create: () => view } }] : [] },
  }
  let requests = 0
  const ui: { schedule(): void, sidebarStatus?: { measure(): void, sync(): void } } = { schedule() { requests++ } }
  const stop = installSidebarStatus({ get: (key: string) => services[key] } as never, ui as never)
  const refresh = () => { ui.sidebarStatus!.measure(); ui.sidebarStatus!.sync() }
  return { toggle, sections, projects, header, fold, refresh, stop, view, sessions, workspaces, status, services, requests: () => requests }
}

test('a project ring belongs only to Projects when Tasks and Recent share the same folded header', () => {
  const { sections, projects, header, fold, refresh, stop, status } = sidebar(undefined, true)
  const seat = surfaceSelector('sidebar-status.group-seat')
  try {
    adoptPrefs(clampPrefs({ ongoingIndicator: 'ring' }))
    status.set(new Map([['p', { running: true }]]))
    refresh()
    expect(sections.querySelectorAll(seat)).toHaveLength(1)
    const owner = sections.querySelector(seat)?.parentElement
    expect(owner?.parentElement?.getAttribute(hostAttribute(SIDEBAR_SECTION_SELECTOR))).toBe('projects')
    expect(owner).toBe(header)
    fold.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'true')
    refresh()
    expect(sections.querySelector(seat)).toBeNull()
    fold.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'false')
    projects.hidden = true
    refresh()
    expect(sections.querySelector(seat)).toBeNull()
  } finally {
    stop()
    adoptPrefs(clampPrefs({}))
    clearPrefsAttributes()
  }
})

test('direct child activity follows the visible project level and the parent’s membership', () => {
  const seat = surfaceSelector('sidebar-status.group-seat')
  const row = document.createElement('div')
  row.setAttribute(PART, 'project-row')
  row.setAttribute(SESSION_ROW_KEY_ATTRIBUTE, 'workspace:project')
  row.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'false')
  row.setAttribute(WORKSPACE_ROW_RUNNING_ATTRIBUTE, 'false')
  const { projects, header, fold, refresh, stop, view, sessions, status, workspaces, requests } = sidebar(row)
  const catalog = (id: string) => ({ values: { subagentCatalog: [{ id }] } })
  const check = (owner?: HTMLElement) => {
    refresh()
    expect([...projects.querySelectorAll(seat)].map(mark => mark.parentElement)).toEqual(owner ? [owner] : [])
  }
  try {
    const list = sessions.getSnapshot()
    const projectionsBySession = { p: catalog('child'), child: catalog('grandchild'), a: catalog('task-child') }
    sessions.set({ ...list, projectionsBySession })
    status.set(new Map(['child', 'grandchild', 'task-child'].map(id => [id, { running: true }])))
    check()
    adoptPrefs(clampPrefs({ ongoingIndicator: 'ring' }))
    check(row)
    const inventory = workspaces.getSnapshot()
    workspaces.set({ ...inventory, items: [
      { workspaceId: 'project', title: 'project', path: '/root', sessionIds: [] },
      { workspaceId: 'inner', title: 'project', path: '/root/inner', sessionIds: ['p'] },
      { workspaceId: 'job', title: 'task', path: '/root/20000101/job', sessionIds: ['a'] },
    ] })
    check()
    view.set({ groupBy: 'workspace-tree', tasks: { groupBy: 'workspace-tree' } })
    check(row)
    const before = requests()
    status.set(new Map([['grandchild', { running: true }], ['task-child', { running: true }]]))
    expect(requests()).toBeGreaterThan(before)
    check()
    status.set(new Map([['child', { running: true }]]))
    workspaces.set({ ...inventory, pinnedSessionIds: ['p'] })
    check()
    workspaces.set({ ...workspaces.getSnapshot(), pinnedSessionIds: [], archivedSessionIds: ['p'] })
    check()
    view.set({ groupBy: 'workspace', archivedFilter: 'only' })
    check(row)
    row.setAttribute(WORKSPACE_ROW_RUNNING_ATTRIBUTE, 'true')
    check(row)
    row.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'true')
    check()
    row.remove()
    fold.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'false')
    check(header)
    sessions.set(list)
    check()
    sessions.set({ ...list, projectionsBySession })
    check(header)
    status.set(new Map([['child', { running: false }]]))
    check()
  } finally {
    stop()
    adoptPrefs(clampPrefs({}))
    clearPrefsAttributes()
  }
})

test('a day without mounted rows still counts task workspaces, follows inventory changes and gives back the toggle', () => {
  const { toggle, refresh, stop, workspaces, requests, services } = sidebar()
  try {
    refresh()
    expect(toggle.querySelector(COUNT)?.textContent).toBe('1')
    expect(toggle.querySelector(COUNT)?.getAttribute('aria-hidden')).toBeNull()
    toggle.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'true')
    refresh()
    expect(toggle.textContent).toBe('Earlier1')
    const before = requests()
    workspaces.set({ ...workspaces.getSnapshot(), archivedSessionIds: [] })
    expect(requests()).toBeGreaterThan(before)
    refresh()
    expect(toggle.textContent).toBe('Earlier2')
    const full = workspaces.getSnapshot()
    workspaces.set({ ...full, items: [] })
    refresh()
    expect(toggle.textContent).toBe('Earlier')
    workspaces.set(full)
    refresh()
    expect(toggle.textContent).toBe('Earlier2')
    delete services.uiWorkspace
    refresh()
    expect(toggle.textContent).toBe('Earlier')
  } finally { stop() }
  const stopped = requests()
  workspaces.set(workspaces.getSnapshot())
  expect(requests()).toBe(stopped)
})

test('a folded Projects header follows only its current unpinned members, even without a mounted tree', () => {
  const { toggle, header, projects, fold, refresh, stop, view, status, workspaces, requests } = sidebar()
  const seat = surfaceSelector('sidebar-status.group-seat')
  const check = (expected: number) => {
    refresh()
    expect(header.querySelectorAll(`:scope > ${seat}`)).toHaveLength(expected)
  }
  try {
    status.set(new Map(['p', 'q', 'a'].map(id => [id, { running: true }])))
    check(0)
    adoptPrefs(clampPrefs({ ongoingIndicator: 'ring' }))
    check(1)
    const before = requests()
    status.set(new Map([['p', { running: true }], ['a', { running: true }]]))
    expect(requests()).toBeGreaterThan(before)
    check(1)
    workspaces.set({ ...workspaces.getSnapshot(), pinnedSessionIds: ['p'] })
    check(0)
    status.set(new Map([['a', { running: true }]]))
    workspaces.set({ ...workspaces.getSnapshot(), pinnedSessionIds: [] })
    check(0)
    status.set(new Map([['q', { running: true }]]))
    check(1)
    fold.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'true')
    check(0)
    fold.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'false')
    projects.hidden = true
    check(0)
    projects.hidden = false
    view.set({ groupBy: 'flat', tasks: { groupBy: 'flat' } })
    check(0)
    expect(toggle.querySelector(COUNT)).toBeNull()
    view.set({ groupBy: 'workspace', archivedFilter: 'only' })
    check(0)
    workspaces.set({ ...workspaces.getSnapshot(), archivedSessionIds: ['q'] })
    check(1)
    expect(toggle.querySelector(COUNT)?.textContent).toBe('2')
  } finally {
    stop()
    adoptPrefs(clampPrefs({}))
    clearPrefsAttributes()
  }
  expect(toggle.querySelector(COUNT)).toBeNull()
  expect(header.querySelector(seat)).toBeNull()
  const stopped = requests()
  status.set(new Map())
  expect(requests()).toBe(stopped)
})
