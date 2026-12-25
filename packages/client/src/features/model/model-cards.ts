import { AUTO_POPOVER_ALL, QUIET_ATTR } from '../../constants'
import { readPrefs } from '../../core/prefs'
import { closestFrom } from '@dsh-claude-style/engine/dom'
import { MODEL_MENU_PANE_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { MODEL_SPEED_PANE } from '@dsh-claude-style/contracts/services'
import { POPOVER_MARGIN, POPOVER_OPEN_DELAY, canOpenPopover, closeOtherPopovers, createHoverIntent, createPointerWatch, positionAnchoredPopover, programmaticPress, registerPopover, removeStrayNodes, setMenuPopoverOpen, unregisterPopover } from '../../shared/popover'
import { pageViewport } from '../../shared/page-zoom'
import { releaseCardHeight } from './card-resize'
import { createModelSubMenu } from './sub-menu'

/**
 * The model picker's two cards: the open, close, dwell and placement of the
 * level-1 list and the More-models card beside it. The two cards are separate
 * boxes with a sliver of desktop between them, so the pointer is tracked
 * while either is up and the gap counts as still inside; the rows themselves
 * are painted by the feature's pass (model-picker.ts), which the cards call
 * back on every open through `onOpen`.
 */
export function createModelCards(options: {
  /** Load the catalog and repaint level 1's rows: a card opening repaints from scratch. */
  onOpen(): void
  /** Release a contributed detail pane when its containing card goes away. */
  onClose(): void
  /** Build level 2's content module when its card is first built (sub-menu.ts). */
  createSub(): ReturnType<typeof createModelSubMenu>
  /** The box both cards hang from: the seat box, with the trigger as its stand-in. */
  anchor(): HTMLElement | null
  /** The trigger the open card hands the focus back to on close. */
  trigger(): HTMLButtonElement | null
  /** Independent registry identity for a picker mounted outside the composer. */
  popoverKey?: string
  owner?: string
  /** Called right after both cards leave the document so row-owned tooltips release too. */
  onDrop?: () => void
}) {
  const popoverKey = options.popoverKey ?? 'model'
  const owner = options.owner ?? 'composer'
  const popoverSelector = `.dsh-claude-model-popover[data-dsh-claude-model-owner="${owner}"]`
  let modelPop: HTMLElement | null = null
  let modelSubPop: HTMLElement | null = null
  let modelBody: HTMLElement | null = null
  let modelFooter: HTMLElement | null = null
  let modelDetail: HTMLElement | null = null
  let sideOpener: HTMLButtonElement | undefined
  const speedSelector = `button[${MODEL_MENU_PANE_ATTRIBUTE}="${MODEL_SPEED_PANE}"]`
  const sideCard = () => sideOpener ? modelDetail : modelSubPop
  /** Level 2's content: the search field and the list it filters (features/model/sub-menu.ts). */
  let modelSub: ReturnType<typeof createModelSubMenu> | null = null
  /**
   * The picker is two cards wide, and the level-2 card only cancels a pending
   * close once the pointer is ON it — so the grace has to cover the journey
   * from a level-1 row, across the gap, onto the sub card. At the shared 100ms
   * a slow traverse ran it out and both cards folded up mid-journey.
   */
  const MODEL_CLOSE_DELAY = 150
  /** Pending fold of level 2 while the pointer is still crossing level 1. */
  let subFoldTimer: ReturnType<typeof setTimeout> | null = null

  function cancelCloseModel() {
    modelHoverIntent.cancel()
    cancelSubFold()
  }

  function cancelSubFold() {
    if (subFoldTimer !== null) {
      clearTimeout(subFoldTimer)
      subFoldTimer = null
    }
  }

  /** Whether the hover preference covers this picker: the `all` scope alone. */
  function hoverOn() {
    return readPrefs().autoPopover === AUTO_POPOVER_ALL
  }

  function scheduleCloseModel() {
    modelHoverIntent.scheduleClose()
  }

  /**
   * Where the pointer last was, tracked only while a card is up. The two cards
   * are separate boxes with a sliver of desktop between them, and a pointer
   * crossing that sliver has not left the picker — without this the grace
   * simply runs out mid-gap and both cards fold. The watch goes with the card:
   * a generation torn down while the card stands would otherwise leave its
   * document listener, and the closure behind it, for the page's life.
   */
  const pointerWatch = createPointerWatch()
  function trackPointerWhileOpen() {
    const wanted = modelPop !== null && modelPop.getAttribute('data-open') === 'true'
    if (wanted) pointerWatch.bind()
    else pointerWatch.unbind()
  }

  /** True while the tracked pointer sits within one card's box, with the same
   *  8px band of desktop around it that covers the sliver of gap between the
   *  two cards. */
  function pointerInCardBox(card: HTMLElement | null) {
    if (card === null || card.getAttribute('data-open') !== 'true') return false
    return pointerWatch.inBox(card, 8)
  }

  /** True while the pointer sits in either card, or in the gap between them. */
  function pointerInPicker() {
    return pointerInCardBox(modelPop) || pointerInCardBox(sideCard())
  }

  /** Close on leave. The gap between the two cards is the intent's keep-alive
   *  (pointerInPicker as stillInside), so reaching here means the pointer is
   *  genuinely away from both cards. */
  function closeModelIfAway() {
    // A reader typing in the level-2 field or toggling a group inside the sub
    // card is still using it: shrinking the card on collapse must not fold it
    // out from under their pointer. Pressing elsewhere or Escape closes it then.
    if ((modelDetail !== null && !sideOpener) || modelSubPop?.contains(document.activeElement)) return
    closeModelPopovers()
  }

  // The picker takes part in the shared popover rule (shared/popover.ts): one
  // entry for BOTH levels, so opening the More-models card never folds the
  // card that carries it.
  const modelHoverIntent = createHoverIntent(openModelPopover, closeModelIfAway, POPOVER_OPEN_DELAY, MODEL_CLOSE_DELAY, pointerInPicker)
  // React owns the localized pane title and openPane callback (D43).
  const speedIntent = createHoverIntent(() => {
    const button = modelFooter?.querySelector<HTMLButtonElement>(`${speedSelector}:hover:enabled`)
    if (button && hoverOn() && !modelDetail) programmaticPress(button)
  }, closeModelIfAway, POPOVER_OPEN_DELAY, MODEL_CLOSE_DELAY, pointerInPicker)
  registerPopover(popoverKey, closeModelPopovers)

  function closeModelPopovers() {
    speedIntent.cancel()
    cancelCloseModel()
    subIntent.cancel()
    // The shared registry calls every closer on each hand-off, and the host
    // feeds the composer's focus changes through the same path. A picker that
    // is already down has nothing to fold: forgetting it here repaints the
    // whole model list while the reader is typing, which causes a multi-second stall.
    const mainOpen = modelPop !== null && modelPop.getAttribute('data-open') === 'true'
    const subOpen = modelSubPop !== null && modelSubPop.getAttribute('data-open') === 'true'
    const hasQuery = modelSub !== null && modelSub.hasQuery()
    if (!mainOpen && !subOpen && !hasQuery) return
    options.onClose()
    if (modelSub !== null) modelSub.forget()
    if (mainOpen && modelPop !== null) setMenuPopoverOpen(modelPop, false, options.trigger())
    if (subOpen && modelSubPop !== null) setMenuPopoverOpen(modelSubPop, false)
  }

  function foldSubMenu() {
    if (sideOpener) options.onClose()
    if (modelSubPop?.getAttribute('data-open') !== 'true') return
    modelSub?.forget()
    setMenuPopoverOpen(modelSubPop, false)
  }

  function openModelPopover() {
    const trigger = options.trigger()
    if (!canOpenPopover(trigger)) return
    cancelCloseModel()
    // One card at a time: the second level is this same choice and stays,
    // every other popover folds (the level's card hangs from the same box, so
    // leaving it up would stack two panels over one corner).
    closeOtherPopovers(popoverKey)
    foldSubMenu()
    // A card opening repaints from scratch: its countdowns were drawn at
    // whatever minute it was last on screen, and a closed card is not part of
    // any signature (rateSignature).
    options.onOpen()
    positionModelPopovers()
    if (modelPop) {
      modelPop.id ||= `dsh-claude-model-menu-${owner}`
      trigger?.setAttribute('aria-controls', modelPop.id)
      setMenuPopoverOpen(modelPop, true, trigger)
    }
  }

  function openModelSub(focusField?: boolean) {
    if (!canOpenPopover(options.trigger())) return
    if (sideOpener) options.onClose()
    if (modelDetail !== null) return
    cancelCloseModel()
    // Open BEFORE placing: the placement pass reads the sub card only while
    // it is marked open, so positioning first would skip it and leave the
    // card at its previous position — every open has to place it fresh.
    if (modelSubPop) setMenuPopoverOpen(modelSubPop, true)
    if (modelSub !== null) {
      modelSub.reset()
      modelSub.render()
      // A press on the More-models cell is a reader asking to look a model up:
      // the field takes the focus. A card the hover opened leaves the focus
      // where the reader had it, since they asked for nothing.
      if (focusField === true) modelSub.focus()
    }
    positionModelPopovers()
  }

  function displayPane(pane: HTMLElement | null, beside?: HTMLButtonElement): boolean {
    if (modelPop === null || modelBody === null || modelFooter === null) return false
    if (pane !== null && modelPop.getAttribute('data-open') !== 'true') return false
    if (modelDetail === pane) return true
    speedIntent.cancel()
    if (pane !== null) {
      cancelCloseModel()
      subIntent.cancel()
      foldSubMenu()
    } else {
      // Folding the side card may race a later leave of the entire picker.
      cancelSubFold()
    }
    sideOpener?.setAttribute('aria-expanded', 'false')
    sideOpener = beside
    modelDetail?.remove()
    modelDetail = pane
    modelBody.hidden = modelFooter.hidden = pane !== null && !beside
    if (pane && beside) {
      beside.setAttribute('aria-expanded', 'true')
      pane.classList.add('dsh-claude-popover-card', 'dsh-claude-model-popover')
      pane.setAttribute('data-dsh-claude-model-owner', owner)
      pane.setAttribute(QUIET_ATTR, '')
      pane.setAttribute('data-open', 'true')
      pane.addEventListener('mouseenter', cancelCloseModel)
      pane.addEventListener('mouseleave', scheduleCloseModel)
      document.body.appendChild(pane)
    } else if (pane) {
      modelPop.removeAttribute('role')
      modelPop.appendChild(pane)
    } else if (modelPop.getAttribute('data-open') === 'true') {
      modelPop.setAttribute('role', 'menu')
    }
    positionModelPopovers()
    return true
  }

  /** Move between visible root rows from the trigger or another menu row. */
  function moveRootFocus(event: KeyboardEvent): boolean {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return false
    const target = event.target
    if (modelPop === null || !(target instanceof Node)
      || (target !== options.trigger() && !modelPop.contains(target))) return false
    const selector = 'button:is([role="menuitem"], [role="menuitemradio"], [role="switch"]):not(:disabled)'
    const rows = Array.from(modelPop.querySelectorAll<HTMLButtonElement>(selector)).filter(row => row.getClientRects().length > 0)
    if (rows.length === 0) return false
    const active = rows.findIndex(row => row === target)
    const next = active < 0 ? (event.key === 'ArrowDown' ? 0 : rows.length - 1)
      : (active + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
    event.preventDefault()
    rows[next].focus()
    return true
  }

  function positionModelPopovers() {
    trackPointerWhileOpen()
    const anchor = options.anchor()
    if (!anchor || !modelPop) return
    // From the box, not the model's button: it is the row's one item and its
    // right edge is what both cards hang from (seat-box.ts).
    const pos = positionAnchoredPopover(anchor, modelPop, { side: 'above', gap: 6 })
    const side = sideCard()
    if (side?.getAttribute('data-open') === 'true') {
      const w2 = side.offsetWidth
      const h2 = side.offsetHeight
      const h1 = modelPop.offsetHeight
      // The window in the same pixels as the two cards' sizes and the
      // position the first level just took (shared/page-zoom.ts).
      const viewport = pageViewport()
      // Beside the first level; flip to its left when the viewport is tight.
      let x2 = pos.x + modelPop.offsetWidth + 2
      if (x2 + w2 > viewport.width - POPOVER_MARGIN) {
        x2 = Math.max(POPOVER_MARGIN, pos.x - 4 - w2)
        if (sideOpener && x2 + w2 > pos.x) {
          // Keep the opener uncovered even when neither side fits (D81).
          positionAnchoredPopover(sideOpener, side, { side: 'above', gap: 2 })
          return
        }
      }
      // Bottom-aligned with the first level; a level 2 TALLER than level 1
      // keeps its top instead, so it cannot push itself off the top edge.
      let y2 = pos.y + Math.max(0, h1 - h2)
      y2 = Math.max(POPOVER_MARGIN, Math.min(y2, viewport.height - h2 - POPOVER_MARGIN))
      side.style.left = `${x2}px`
      side.style.top = `${y2}px`
    }
  }

  /** Whether this call built either card's nodes fresh; the caller drops its render signature. */
  function ensureModelChrome() {
    let rebuilt = false
    // Idempotence guard, not just a null check: the picker's own teardown
    // sweep, or a hot-reload generation's stray sweep, can REMOVE the
    // popover node while the closure still references it. With a null-only
    // check the reference stays non-null-but-detached and is never rebuilt
    // — the trigger then toggles a popover that is not in the document and
    // the picker silently loses its click effect. The account footer's
    // equivalent guard (footArea.contains) is the established pattern.
    // Rebuilding also re-points the body and footer children; the rebuild is
    // answered to the caller, whose next paint drops its render signature and
    // fills the fresh nodes before the card can be seen.
    if (modelPop === null || modelPop.parentElement === null) {
      rebuilt = true
      modelPop = document.createElement('div')
      modelPop.className = 'dsh-claude-popover-card dsh-claude-model-popover'
      modelPop.setAttribute('data-dsh-claude-model-owner', owner)
      modelPop.setAttribute(QUIET_ATTR, '')
      setMenuPopoverOpen(modelPop, false)
      modelBody = document.createElement('div')
      modelBody.className = 'dsh-claude-popover-body'
      modelPop.appendChild(modelBody)
      modelFooter = document.createElement('div')
      modelFooter.className = 'dsh-claude-model-footer'
      modelPop.appendChild(modelFooter)
      modelPop.addEventListener('mouseenter', cancelCloseModel)
      // Delegate mouseover: moving from a side card's opener to another
      // row never crosses the popover's boundary. A move within the same
      // button must not restart the dwell.
      modelPop.addEventListener('mouseover', e => {
        const speed = closestFrom(e.target, speedSelector)
        if (speed && hoverOn() && !modelDetail && !(e.relatedTarget instanceof Node && speed.contains(e.relatedTarget))) {
          speedIntent.scheduleOpen()
        }
        const side = sideCard()
        if (side?.getAttribute('data-open') !== 'true') return
        if (sideOpener ? speed === sideOpener : closestFrom(e.target, '.dsh-claude-model-cell')) {
          cancelCloseModel()
          return
        }
        // Delayed, not immediate: the sub card sits BESIDE level 1, so a
        // pointer on its way from the cell to the sub crosses level 1's own
        // rows — folding on the spot made that journey impossible at any
        // speed. Folding now waits out the same grace, and stands down only
        // when the pointer has meanwhile reached the sub card itself: the
        // pointer still being on level 1 means it left the More-models cell,
        // which is exactly when level 2 folds.
        if (subFoldTimer !== null) clearTimeout(subFoldTimer)
        subFoldTimer = setTimeout(() => {
          subFoldTimer = null
          if (pointerInCardBox(side)) return
          foldSubMenu()
        }, MODEL_CLOSE_DELAY)
      })
      modelPop.addEventListener('mouseleave', scheduleCloseModel)
      document.body.appendChild(modelPop)
    }
    if (modelSubPop === null || modelSubPop.parentElement === null) {
      rebuilt = true
      modelSubPop = document.createElement('div')
      modelSubPop.className = 'dsh-claude-popover-card dsh-claude-model-popover dsh-claude-model-popover-sub'
      modelSubPop.setAttribute('data-dsh-claude-model-owner', owner)
      modelSubPop.setAttribute(QUIET_ATTR, '')
      setMenuPopoverOpen(modelSubPop, false)
      modelSub = options.createSub()
      // The field is pinned above the list: the reader sees what they typed
      // while they scroll the matches under it, the way level 1 keeps its
      // footer still. Only the body scrolls (the sheet).
      modelSubPop.appendChild(modelSub.head)
      modelSubPop.appendChild(modelSub.body)
      // The card holds the reader's typing, so a press anywhere inside it must
      // not be read as a press outside: the scheduler's own `owns` covers it.
      modelSubPop.addEventListener('mouseenter', cancelCloseModel)
      modelSubPop.addEventListener('mouseleave', scheduleCloseModel)
      document.body.appendChild(modelSubPop)
    }
    return rebuilt
  }

  /**
   * The More-models cell drills in on the same dwell/grace as the trigger. Held
   * here rather than built inside the returned object, so dispose can cancel a
   * dwell still waiting: its timer would otherwise fire into a feature that has
   * been torn down and open a card nothing owns.
   */
  const subIntent = createHoverIntent(openModelSub, closeModelIfAway, POPOVER_OPEN_DELAY, MODEL_CLOSE_DELAY, pointerInPicker)

  return {
    body: () => modelBody,
    footer: () => modelFooter,
    popover: () => modelPop,
    subPopover: sideCard,
    sub: () => modelSub,
    mainOpen() { return modelPop !== null && modelPop.getAttribute('data-open') === 'true' },
    subOpen() { return modelSubPop !== null && modelSubPop.getAttribute('data-open') === 'true' },
    detailOpen() { return modelDetail !== null },
    displayPane,
    moveRootFocus,
    hoverOn,
    scheduleOpenMain: () => modelHoverIntent.scheduleOpen(),
    scheduleClose: scheduleCloseModel,
    subIntent,
    openMain: openModelPopover,
    openSub: openModelSub,
    closeAll: closeModelPopovers,
    position: positionModelPopovers,
    ensureChrome: ensureModelChrome,
    sweep() { removeStrayNodes(document, popoverSelector, [modelPop, modelSubPop]) },
    /** Take both cards out of the document and forget their nodes; the seat is the pass's to sweep. */
    dropNodes() {
      modelSub?.release()
      options.onClose()
      removeStrayNodes(document, popoverSelector, [])
      options.onDrop?.()
      modelPop = null
      modelSubPop = null
      modelBody = null
      modelFooter = null
      modelDetail = null
      modelSub = null
      pointerWatch.unbind()
      speedIntent.cancel()
      cancelCloseModel()
    },
    /** Leave the shared popover registry, with no dwell left waiting to open a card, and stop a travel whose animation would outlive this generation. */
    dispose() {
      subIntent.cancel()
      speedIntent.cancel()
      unregisterPopover(popoverKey)
      modelSub?.release()
      releaseCardHeight()
    },
  }
}
