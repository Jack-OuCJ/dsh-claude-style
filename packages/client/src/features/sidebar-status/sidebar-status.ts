import { SIDEBAR_SLOT_SELECTOR, SESSION_PHASE_ATTRIBUTE, SESSION_TITLE_CLIPPED_ATTRIBUTE, SESSION_TITLE_MARQUEE_ATTRIBUTE, SESSION_TITLE_SCROLLED_ATTRIBUTE, WORKSPACE_ROW_EXPANDED_ATTRIBUTE, WORKSPACE_ROW_RUNNING_ATTRIBUTE, WORKSPACE_ROW_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { observeMatches, subscribeMutations } from '@dsh-claude-style/engine/bus'
import { findSidebarRoot } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { FeatureUi } from '../../core/feature'
import { RightSessionStatus } from './row-status'
import { createSectionStatus } from './section-status'
import { watchWorkspaceExpansion, WorkspaceGroupStatus } from './group-status'
import { PART_ATTR } from '../../constants'
import type manifest from './sidebar-status.manifest'

/** Repaint the native indicator at the end the reader picked; the host remains its state owner (D43). */
export function install(ctx: HostContext, ui: FeatureUi<typeof manifest>) {
  const schedule = () => ui.schedule?.()
  const observedAttributes = new Set([SESSION_PHASE_ATTRIBUTE, WORKSPACE_ROW_EXPANDED_ATTRIBUTE, PART_ATTR, 'hidden', 'aria-hidden', 'contenteditable', 'style', 'class'])
  // The host's marquee toggles these on a hovered title without changing
  // title eligibility; the stylesheet suspends shimmer while data-marquee stands.
  const marqueeAttributes = new Set([SESSION_TITLE_MARQUEE_ATTRIBUTE, SESSION_TITLE_SCROLLED_ATTRIBUTE, SESSION_TITLE_CLIPPED_ATTRIBUTE])
  const rows = observeMatches<HTMLElement>(`${SIDEBAR_SLOT_SELECTOR} [data-dsh-claude-part~="session-row"]`, schedule)
  const groupRows = observeMatches<HTMLElement>(`${SIDEBAR_SLOT_SELECTOR} ${WORKSPACE_ROW_SELECTOR}`, schedule)
  const groups = new WorkspaceGroupStatus(ctx, () => groupRows.all(), schedule)
  const sections = createSectionStatus(ctx, schedule)
  const tracked = new Map<HTMLElement, RightSessionStatus>()
  let present = new Set<HTMLElement>()
  // Per row: the titles the tracked rows hold, rebuilt by each write after the
  // departed rows leave, and emptied with them on teardown.
  const heldTitles = new Set<HTMLElement>()
  let watchedRoot: HTMLElement | null = null
  let stopWatch: (() => void) | null = null
  let stopExpansion: (() => void) | null = null
  function measure() {
    // Both watches stay on the root so their number is independent of the row count.
    const root = findSidebarRoot()
    if (root !== watchedRoot) {
      stopWatch?.()
      watchedRoot = root
      stopWatch = root === null ? null : subscribeMutations(root, {
        childList: true, characterData: true, subtree: true, attributes: true,
      }, records => {
        // A plugin's own title attributes can switch generated content on or
        // off, and only a running title's generated content is judged; a title
        // starts running through its dot, which arrives as a node or a phase
        // attribute above; a workspace's own running attribute also stands
        // alone. This root watch covers both (D40).
        if (records.some(record => record.type !== 'attributes'
          || observedAttributes.has(record.attributeName ?? '')
          || record.attributeName === WORKSPACE_ROW_RUNNING_ATTRIBUTE && record.target instanceof HTMLElement && record.target.matches(WORKSPACE_ROW_SELECTOR)
          || record.target instanceof HTMLElement && !marqueeAttributes.has(record.attributeName ?? '')
            && (heldTitles.has(record.target) || record.target.parentElement !== null && heldTitles.has(record.target.parentElement)))) schedule()
      })
      stopExpansion?.()
      stopExpansion = root === null ? null : watchWorkspaceExpansion(root)
    }
    present = new Set(rows.all())
    for (const row of present) {
      let view = tracked.get(row)
      if (view === undefined) {
        view = new RightSessionStatus(row, schedule)
        tracked.set(row, view)
      }
      view.measure()
    }
    groups.measure()
    sections.measure()
  }
  function sync() {
    for (const row of present) tracked.get(row)?.sync()
    groups.sync()
    sections.sync()
    for (const [row, view] of tracked) if (present.has(row) === false) {
      view.dispose()
      tracked.delete(row)
    }
    heldTitles.clear()
    for (const view of tracked.values()) {
      const title = view.heldTitle
      if (title !== null) heldTitles.add(title)
    }
  }
  function teardown() {
    stopWatch?.()
    stopWatch = null
    stopExpansion?.()
    stopExpansion = null
    watchedRoot = null
    rows.release()
    groups.dispose()
    sections.dispose()
    groupRows.release()
    for (const view of tracked.values()) view.dispose()
    tracked.clear()
    present.clear()
    heldTitles.clear()
  }
  ui.sidebarStatus = { measure, sync, skipOnContentOnly: true, teardown }
  return teardown
}
