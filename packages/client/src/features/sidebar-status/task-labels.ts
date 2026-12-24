import { SIDEBAR_SECTION_SELECTOR, TASK_DAY_SELECTOR, WORKSPACE_ROW_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { PART_ATTR } from '../../constants'
import { inPagePixels } from '../../shared/page-zoom'

const LABEL = `:scope > [${PART_ATTR}~="row-project-text"] > [${PART_ATTR}~="row-title"]`

/** Keep the native text, ellipsis, hover card and accessible name. Only the leading marker
 * scrolls out of the title's clipped box; the actual font determines its advance (D40, D81). */
export class TaskLabels {
  /** 按行：release the indent when its title leaves the task tree or the theme unloads. */
  private readonly applied = new Map<HTMLElement, string>()
  private readonly pending: { title: HTMLElement; indent: string }[] = []

  measure(rows: readonly HTMLElement[]) {
    this.pending.length = 0
    // One style for every task label. Re-measure on the next pass so a font or zoom
    // change cannot leave stale widths, even when the host reuses all the rows.
    const advances = new Map<string, string>()
    for (const row of rows) {
      const section = row.closest(TASK_DAY_SELECTOR)?.closest<HTMLElement>(SIDEBAR_SECTION_SELECTOR)
      if (section?.dataset.sidebarSection !== 'tasks' || !row.matches(WORKSPACE_ROW_SELECTOR)) continue
      const title = row.querySelector<HTMLElement>(LABEL)
      const text = title?.firstChild
      if (!title || title.isContentEditable || !(text instanceof Text) || text.nextSibling) continue
      if (title.style.textIndent && title.style.textIndent !== this.applied.get(title)) continue
      const marker = /^\[Agent\]\s*(?=\S)/.exec(text.data)
      if (!marker) continue
      let indent = advances.get(marker[0])
      if (!indent) {
        const range = document.createRange()
        range.setStart(text, 0)
        range.setEnd(text, marker[0].length)
        const width = inPagePixels(range.getBoundingClientRect().width)
        if (!width) continue
        indent = `${-Number(width.toFixed(3))}px`
        advances.set(marker[0], indent)
      }
      this.pending.push({ title, indent })
    }
  }

  sync() {
    for (const { title, indent } of this.pending) {
      if (this.applied.get(title) !== indent || !title.style.textIndent) title.style.textIndent = indent
      this.applied.delete(title)
    }
    for (const [title, indent] of this.applied) {
      if (title.style.textIndent === indent) title.style.removeProperty('text-indent')
    }
    this.applied.clear()
    for (const { title } of this.pending) this.applied.set(title, title.style.textIndent)
  }

  dispose() {
    this.pending.length = 0
    this.sync()
  }
}
