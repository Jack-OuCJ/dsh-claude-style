import { SESSION_ROW_KEY_ATTRIBUTE, WORKSPACE_ROW_EXPANDED_ATTRIBUTE, WORKSPACE_ROW_RUNNING_ATTRIBUTE, WORKSPACE_ROW_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { isNonPrimarySessionOrigin } from '@dsh-claude-style/contracts/services'
import { subscribeMutations } from '@dsh-claude-style/engine/bus'
import { hostSessionStatus, hostSessions, hostSnapshot, hostWorkspaceView, hostWorkspaces } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import { PART_ATTR } from '../../constants'
import { readPrefs } from '../../core/prefs'
import { createIdentityMemo } from '../../shared/identity-memo'
import { createSourceFollow } from '../../shared/source-follow'
import { WorkspaceRunningMark } from './group-mark'
import { runningWorkspaces } from './running-groups'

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

/**
 * The mark a closed workspace row carries while a session under it runs.
 *
 * Native rows publish running state for their own section's tree (D3, D43).
 * Only unmarked legacy rows need the host's running-session and workspace lists
 * to infer a closed group's status. The inferred ids are rebuilt when those
 * snapshots change. The mark itself is written after the measure phase.
 */
export class WorkspaceGroupStatus {
  /** 按行: the mark each marked row owns, dropped when the row leaves the document. */
  private readonly marks = new Map<HTMLElement, WorkspaceRunningMark>()
  /** 按行: the rows that carry a mark after the last measure, rebuilt from the page's rows. */
  private wanted = new Set<HTMLElement>()
  /** The three lists this mark reads, followed so a status change with no page node asks for a pass. */
  private readonly sources: ReturnType<typeof createSourceFollow>
  /** The workspace ids holding a running session, kept while the snapshots they came from stand. */
  private readonly marked = createIdentityMemo<ReadonlySet<string> | null>()

  /**
   * @param ctx - the host context the lists are read from.
   * @param rows - the workspace rows on the page.
   * @param schedule - asks for the pass that writes what a moving status means.
   */
  constructor(private readonly ctx: HostContext, private readonly rows: () => HTMLElement[], schedule: () => void) {
    this.sources = createSourceFollow(schedule)
  }

  measure() {
    this.wanted = this.read()
  }

  sync() {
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
  private runningIds(): ReadonlySet<string> | null {
    const statusSource = hostSessionStatus(this.ctx)
    const sessionsSource = hostSessions(this.ctx)?.list ?? null
    const workspacesSource = hostWorkspaces(this.ctx)?.list ?? null
    this.sources.follow([statusSource, sessionsSource, workspacesSource])
    const workspaces = hostSnapshot(workspacesSource)
    const sessions = hostSnapshot(sessionsSource)
    const status = hostSnapshot(statusSource)
    const view = hostWorkspaceView(this.ctx)
    const nested = view !== null && view.getSnapshot().groupBy === 'workspace-tree'
    return this.marked.get([workspaces, sessions, status, nested], () => {
      // A list that has not answered says nothing about who runs; no mark is
      // drawn from a guess, and a mark already standing is taken away.
      if (workspaces === null || sessions === null || workspaces.phase === 'pending' || !Array.isArray(workspaces.items)) return null
      const running = new Set<string>()
      for (const id of sessions.ids) {
        const summary = sessions.byId?.[id]
        if (summary === undefined || summary === null || isNonPrimarySessionOrigin(summary.origin)) continue
        const live = typeof status?.get === 'function' ? status.get(id)?.running : undefined
        if ((live ?? summary.running) === true) running.add(id)
      }
      return runningWorkspaces(workspaces.items, running, nested)
    })
  }

  /** The rows that should carry a mark now: closed workspaces holding a running session. */
  private read(): Set<HTMLElement> {
    // 按行: one measure's wanted rows, all still on the page.
    const wanted = new Set<HTMLElement>()
    let marked: ReadonlySet<string> | null | undefined
    for (const row of this.rows()) {
      const key = row.getAttribute(SESSION_ROW_KEY_ATTRIBUTE)
      // The native Recent heading also has a workspace key for keyboard traversal.
      if (key === null || !key.startsWith(KEY_PREFIX) || !row.matches(PROJECT_ROW_SELECTOR)) continue
      if (row.getAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE) === 'true') continue
      const id = key.slice(KEY_PREFIX.length)
      const native = id === '' ? null : row.getAttribute(WORKSPACE_ROW_RUNNING_ATTRIBUTE)
      if (native !== null) {
        if (native === 'true') wanted.add(row)
        continue
      }
      if (marked === undefined) {
        try {
          marked = this.runningIds()
        } catch {
          // A legacy host can still hand out a torn-down source. The failure
          // leaves only those inferred marks absent; native rows remain usable.
          marked = null
        }
      }
      if (marked?.has(id)) wanted.add(row)
    }
    if (marked === undefined) {
      this.sources.release()
      this.marked.clear()
    }
    return wanted
  }

  dispose() {
    this.sources.release()
    this.marked.clear()
    for (const mark of this.marks.values()) mark.dispose()
    this.marks.clear()
    this.wanted.clear()
  }
}
