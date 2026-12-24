import { QUIET_ATTR, SIDEBAR_RUNNING_TITLE_ATTR, SIDEBAR_STATUS_ATTR } from '../../constants'
import { observeSize } from '@dsh-claude-style/engine/bus'
import { SIDEBAR_SECTION_SELECTOR, SESSION_PHASE_ATTRIBUTE, SESSION_SCHEDULE_SELECTOR, SESSION_STATUS_OUTLET_SELECTOR, SLOT_ERROR_ATTRIBUTE, SLOT_ITEM_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { setAttributeIfChanged } from '@dsh-claude-style/engine/dom'

const ROW_PHASE = 'data-dsh-claude-row-phase'

/**
 * Whether a list-slot outlet renders any visible content. List slots wrap each
 * registrant in a `[data-slot-item]` element that remains mounted when the
 * registrant returns null; empty wrappers, error boundaries and whitespace hold
 * no leading decoration.
 */
function outletHasContent(outlet: Element, except?: Element): boolean {
  for (const node of outlet.childNodes) {
    if (node instanceof Text) {
      if ((node.textContent ?? '').trim().length > 0) return true
      continue
    }
    if (node instanceof Element) {
      if (node === except || node.hasAttribute(SLOT_ERROR_ATTRIBUTE)) continue
      if (node.hasAttribute(SLOT_ITEM_ATTRIBUTE)) {
        if (outletHasContent(node, except)) return true
        continue
      }
      return true
    }
  }
  return false
}

/** Keep the host's primary status, screen-reader labels and event targets in place. */
export class RightSessionStatus {
  private icon: HTMLElement | null = null
  private title: HTMLElement | null = null
  private stopTitleSize: (() => void) | null = null
  private measured: { state: 'active' | 'idle' | 'foreign' | 'scheduled'; phase: string | null; title: HTMLElement | null; applicable: boolean } | null = null

  constructor(readonly row: HTMLElement, private readonly changed?: () => void) {}

  /**
   * The running title this row holds after its last write, whether or not a
   * plugin has taken its glyphs over: the one title whose attributes can turn
   * the shimmer on or off.
   */
  get heldTitle(): HTMLElement | null {
    return this.title
  }

  measure() {
    const slot = this.row.querySelector(':scope > [data-dsh-claude-part~="row-slot"]')
    let state: 'active' | 'idle' | 'foreign' | 'scheduled' = 'idle'
    const dot = slot?.querySelector(`:scope > [${SESSION_PHASE_ATTRIBUTE}]`)
    const phase = dot?.getAttribute(SESSION_PHASE_ATTRIBUTE) ?? null
    if (slot) {
      const outlet = [...slot.children].find(child => child.matches(SESSION_STATUS_OUTLET_SELECTOR))
      // Only ui-schedule's standalone clock can travel with the resting controls (D43).
      const clock = !dot && this.row.closest(SIDEBAR_SECTION_SELECTOR) ? outlet?.querySelector(SESSION_SCHEDULE_SELECTOR) : null
      if (outlet && outletHasContent(outlet, clock ?? undefined)) state = 'foreign'
      else if (clock) state = 'scheduled'
      else if (phase === 'idle') state = 'idle'
      else if (dot) state = 'active'
      else {
        // An empty native outlet occupies no content; another plugin's leading decoration stays leading.
        for (const node of slot.childNodes) {
          if (node instanceof Element && node.matches(SESSION_STATUS_OUTLET_SELECTOR) && !outletHasContent(node)) continue
          if (node instanceof Text && node.textContent?.trim().length === 0) continue
          state = 'foreign'
          break
        }
      }
    }
    const candidate = state === 'active' && phase === 'ongoing' ? this.row.querySelector(':scope > [data-dsh-claude-part~="row-title"]') : null
    const title = candidate instanceof HTMLElement ? candidate : null
    this.measured = { state, phase, title, applicable: title !== null && this.titleApplicable(title) }
  }

  sync() {
    if (this.measured === null) return
    const { state, phase, title, applicable } = this.measured
    if (state === 'active' && phase) setAttributeIfChanged(this.row, ROW_PHASE, phase)
    else this.row.removeAttribute(ROW_PHASE)
    setAttributeIfChanged(this.row, SIDEBAR_STATUS_ATTR, state)
    // The host owns both row pseudo-elements for drag insertion markers (D43).
    if (state === 'foreign' || !this.row.closest(SIDEBAR_SECTION_SELECTOR)) {
      this.icon?.remove()
      this.icon = null
    } else if (this.icon?.parentElement !== this.row) {
      this.icon = document.createElement('span')
      this.icon.className = 'dsh-claude-session-icon'
      this.icon.setAttribute('aria-hidden', 'true')
      this.icon.setAttribute(QUIET_ATTR, '')
      this.row.append(this.icon)
    }
    if (title !== this.title) {
      this.stopTitleSize?.()
      this.title = title
      this.stopTitleSize = title && this.changed ? observeSize(title, this.changed) : null
    }
    if (applicable) setAttributeIfChanged(this.row, SIDEBAR_RUNNING_TITLE_ATTR, '')
    else this.row.removeAttribute(SIDEBAR_RUNNING_TITLE_ATTR)
  }

  /** Only the host's visible plain title is painted; editors and foreign rich content keep the native marker. */
  private titleApplicable(title: HTMLElement) {
    if (!title.isConnected || !title.textContent?.trim() || title.isContentEditable) return false
    if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(title.tagName)) return false
    const travel = title.firstElementChild
    if (travel && (!(travel instanceof HTMLSpanElement) || title.childNodes.length !== 1 || travel.childElementCount !== 0
      || !travel.matches('[data-dsh-claude-part~="row-title-travel"]') || travel.isContentEditable)) return false
    for (let node: HTMLElement | null = travel ?? title; node; node = node.parentElement) {
      if (node.hidden || node.getAttribute('aria-hidden') === 'true') return false
      if (node === this.row) break
    }
    return this.paintsNativeText(title) && (!travel || this.paintsNativeText(travel))
  }

  private paintsNativeText(title: HTMLElement) {
    // Generated content can replace a plugin-hidden native title (D43).
    // Clipping our gradient to those hidden glyphs would paint a second title.
    for (const pseudo of ['::before', '::after']) {
      const content = getComputedStyle(title, pseudo).content
      if (content !== 'none' && content !== 'normal') return false
    }
    const style = getComputedStyle(title)
    const box = title.getBoundingClientRect()
    return style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) > 0 && box.width > 0 && box.height > 0
  }

  dispose() {
    this.icon?.remove()
    this.icon = null
    this.stopTitleSize?.()
    this.stopTitleSize = null
    this.title = null
    this.measured = null
    this.row.removeAttribute(SIDEBAR_RUNNING_TITLE_ATTR)
    this.row.removeAttribute(SIDEBAR_STATUS_ATTR)
    this.row.removeAttribute(ROW_PHASE)
  }
}
