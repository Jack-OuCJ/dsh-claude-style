import { SESSION_ROW_KEY_ATTRIBUTE, SIDEBAR_FOLDED_SELECTOR, WORKSPACE_ROW_EXPANDED_ATTRIBUTE, WORKSPACE_ROW_RUNNING_ATTRIBUTE, WORKSPACE_ROW_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { ONGOING_INDICATOR_RING } from '@dsh-claude-style/contracts/prefs'
import { isNonPrimarySessionOrigin } from '@dsh-claude-style/contracts/services'
import type { HostSectionService, HostSectionView } from '@dsh-claude-style/contracts/workspace-sections'
import { subscribeMutations } from '@dsh-claude-style/engine/bus'
import { currentSessionId, hostSessionStatus, hostSessions, hostSnapshot, hostUiWorkspace, hostWorkspaceView, hostWorkspaces } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import { PART_ATTR } from '../../constants'
import { readPrefs } from '../../core/prefs'
import { createIdentityMemo } from '../../shared/identity-memo'
import { createSourceFollow } from '../../shared/source-follow'
import { WorkspaceRunningMark } from './group-mark'
import { runningWorkspaces } from './running-groups'
import { childRings, ringMembership } from './section-model'
import { TaskLabels } from './task-labels'

/** The host keys a workspace row `workspace:` and the Workspace id. */
const KEY_PREFIX = 'workspace:'
const PROJECT_ROW_SELECTOR = `[${PART_ATTR}~="project-row"]`
const TREE_BODY_SELECTOR = `[${PART_ATTR}~="tree-body"]`

function isRowMotion(animation: Animation, tree: Element): boolean {
  if (!animation.pending || animation.playState !== 'running') return false
  if (animation instanceof CSSAnimation || animation instanceof CSSTransition) return false
  const effect = animation.effect
  if (!(effect instanceof KeyframeEffect) || !(effect.target instanceof HTMLElement)) return false
  const row = effect.target
  const timing = effect.getTiming()
  if (timing.iterations !== 1 || timing.easing !== 'ease-out') return false
  const exit = row.inert && row.parentElement?.parentElement === tree && timing.fill === 'forwards'
  if (!exit && !row.hasAttribute(SESSION_ROW_KEY_ATTRIBUTE)) return false
  const frames = effect.getKeyframes()
  return frames.length === 2 && frames[0].opacity !== undefined && frames[1].opacity === (exit ? '0' : '1')
}

/**
 * AnimatedRows starts row fades and shifts in the same commit as aria-expanded.
 * Finish them before paint so the host still runs its exit-clone cleanup (D3, D40).
 */
export function watchWorkspaceExpansion(root: HTMLElement) {
  return subscribeMutations(root, {
    attributes: true, attributeFilter: [WORKSPACE_ROW_EXPANDED_ATTRIBUTE], subtree: true, beforePaint: true,
  }, records => {
    // 按界面：deduplicate nested project toggles within this mutation batch only.
    const trees = new Set<Element>()
    for (const { target } of records) {
      if (!(target instanceof HTMLElement) || !target.matches(PROJECT_ROW_SELECTOR + WORKSPACE_ROW_SELECTOR)) continue
      const tree = target.closest(TREE_BODY_SELECTOR)
      if (tree !== null) trees.add(tree)
    }
    for (const tree of trees) {
      for (const animation of tree.getAnimations({ subtree: true })) {
        if (isRowMotion(animation, tree)) animation.finish()
      }
    }
  })
}

interface GroupActivity {
  children?: ReadonlySet<string>
  legacy(): ReadonlySet<string>
}

/** Native rows publish primary session activity for their own tree. Rings also reflect direct children (D3, D43). */
export class WorkspaceGroupStatus {
  /** 按行: the mark each marked row owns, dropped when the row leaves the document. */
  private readonly marks = new Map<HTMLElement, WorkspaceRunningMark>()
  /** 按行: the rows that carry a mark after the last measure, rebuilt from the page's rows. */
  private wanted = new Set<HTMLElement>()
  private readonly sources: ReturnType<typeof createSourceFollow>
  private readonly marked = createIdentityMemo<GroupActivity | null>()

  /**
   * @param ctx - the host context the lists are read from.
   * @param rows - the workspace rows on the page.
   * @param schedule - asks for the pass that writes what a moving status means.
   */
  constructor(private readonly ctx: HostContext, private readonly rows: () => HTMLElement[], schedule: () => void) {
    this.sources = createSourceFollow(schedule)
  }

  private readonly labels = new TaskLabels()

  measure() {
    const rows = this.rows()
    this.labels.measure(rows)
    this.wanted = this.read(rows)
  }

  sync() {
    this.labels.sync()
    const look = readPrefs().ongoingIndicator
    for (const [row, mark] of this.marks) {
      if (this.wanted.has(row) && row.isConnected) continue
      mark.dispose()
      this.marks.delete(row)
    }
    for (const row of this.wanted) {
      if (!row.isConnected) continue
      let mark = this.marks.get(row)
      if (mark === undefined) {
        mark = new WorkspaceRunningMark(row)
        this.marks.set(row, mark)
      }
      mark.update(true, look)
    }
  }

  /** The workspace ids a closed row is marked for, or null while the lists have not answered. */
  private runningIds(ring: boolean): GroupActivity | null {
    const statusSource = hostSessionStatus(this.ctx)
    const sessionsSource = hostSessions(this.ctx)?.list ?? null
    const workspacesSource = hostWorkspaces(this.ctx)?.list ?? null
    const store = hostWorkspaceView(this.ctx)
    this.sources.follow([statusSource, sessionsSource, workspacesSource, store])
    const workspaces = hostSnapshot(workspacesSource)
    const sessions = hostSnapshot(sessionsSource)
    const status = hostSnapshot(statusSource)
    const view: HostSectionView | undefined = store?.getSnapshot()
    const owner: HostSectionService | null = ring ? hostUiWorkspace(this.ctx) : null
    const classify = owner?.sectionForWorkspace
    const current = ring ? currentSessionId(this.ctx) : null
    const today = classify ? new Date().setHours(0, 0, 0, 0) : null
    return this.marked.get([workspaces, sessions, status, view, ring, classify, current, today], () => {
      if (!workspaces || !sessions || sessions.phase === 'pending' || workspaces.phase === 'pending' || !Array.isArray(workspaces.items)) return null
      const active = ring ? ringMembership(workspaces, sessions, current, status) : null
      const children = active && classify && view && today !== null ? childRings(workspaces.items, classify, view, today, active) : undefined
      // Avoid building a second tree on hosts that publish all workspace flags.
      let inferred: ReadonlySet<string> | undefined
      return {
        children,
        legacy() {
          if (inferred) return inferred
          const running = new Set<string>()
          for (const id of sessions.ids) {
            const summary = sessions.byId?.[id]
            if (!summary || isNonPrimarySessionOrigin(summary.origin)) continue
            const live = active ? active(id, view?.archivedFilter) : status?.get(id)?.running ?? summary.running
            if (live) running.add(id)
          }
          inferred = runningWorkspaces(workspaces.items, running, view?.groupBy === 'workspace-tree')
          return inferred
        },
      }
    })
  }

  /** The rows that should carry a mark now: closed workspaces holding a running session. */
  private read(rows: HTMLElement[]): Set<HTMLElement> {
    // 按行: one measure's wanted rows, all still on the page.
    const wanted = new Set<HTMLElement>()
    let marked: GroupActivity | null | undefined
    const ring = readPrefs().ongoingIndicator === ONGOING_INDICATOR_RING
    for (const row of rows) {
      if (ring && row.closest(SIDEBAR_FOLDED_SELECTOR)) continue
      const key = row.getAttribute(SESSION_ROW_KEY_ATTRIBUTE)
      // The native Recent heading also has a workspace key for keyboard traversal.
      if (key === null || !key.startsWith(KEY_PREFIX) || !row.matches(PROJECT_ROW_SELECTOR)) continue
      if (row.getAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE) === 'true') continue
      const id = key.slice(KEY_PREFIX.length)
      const native = id === '' ? null : row.getAttribute(WORKSPACE_ROW_RUNNING_ATTRIBUTE)
      if (native === 'true') {
        wanted.add(row)
        continue
      }
      if (native !== null && !ring) continue
      try {
        if (marked === undefined) marked = this.runningIds(ring)
        const ids = native === null ? marked?.legacy() : marked?.children
        if (ids?.has(id)) wanted.add(row)
      } catch {
        // A torn-down source leaves only inferred marks absent; native rows remain usable (D12).
        marked = null
      }
    }
    if (marked === undefined) {
      this.sources.release()
      this.marked.clear()
    }
    return wanted
  }

  dispose() {
    this.labels.dispose()
    this.sources.release()
    this.marked.clear()
    for (const mark of this.marks.values()) mark.dispose()
    this.marks.clear()
    this.wanted.clear()
  }
}
