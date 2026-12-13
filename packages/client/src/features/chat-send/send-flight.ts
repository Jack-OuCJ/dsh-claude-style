import { subscribeMutations } from '@dsh-claude-style/engine/bus'
import { requestFrame } from '@dsh-claude-style/engine/frame'
import { CHAT_FLYING_ATTR, MESSAGE_ENTER_GROW, MESSAGE_FOLD_ATTR } from '../../constants'
import { motionReduced, readPrefs } from '../../core/prefs'
import { startMorph } from './send-morph'
import { currentRow, lastUserRow, takeFreshEcho, touchesUserRow } from '../../shared/send-rows'
import { watchGrowEnter } from './send-grow'
import { CHAT_FLIGHT_MS, CHAT_LANDING_MS } from './send-shape'
import { CHAT_SEND_GHOST_ATTR, snapshotComposer } from './send-snapshot'
import { CHAT_FLOW_SELECTOR, COMPOSER_CARD_SELECTOR, SUBMISSION_ECHO_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { conversationColumn, userBubble } from '@dsh-claude-style/engine/chat-dom'
import { findComposerCard, findComposerInput } from '@dsh-claude-style/engine/host'
import { motionEase } from '../../shared/motion'
import { inPageBox, pageViewport } from '../../shared/page-zoom'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { FeatureHandle } from '@dsh-claude-style/engine/scheduler'
import type { FeatureUi } from '../../core/feature'
import type manifest from './send-flight.manifest'
import type { ComposerSnapshot } from './send-snapshot'

/** A submission's origin: the composer card read at the press. */
interface SendOrigin {
  capturedAt: number
  snapshot: ComposerSnapshot
  card: HTMLElement
}

interface Takeoff {
  draft: SendOrigin
  previous: HTMLElement | null
  hidden: HTMLElement
  destination: { bubble: HTMLElement, box: DOMRect } | null
}

interface Offset {
  x: number
  y: number
}

interface Correction {
  animation: Animation
  from: Offset
}

/** One flight in progress. */
interface Flight {
  morph: NonNullable<ReturnType<typeof startMorph>>
  /** The fixed endpoint of the original mover and the latest outer correction. */
  targetAt: { left: number, top: number }
  offset: Offset
  correction: Correction | null
  previous: HTMLElement | null
  hidden: HTMLElement
  /** Take-off edge, used while the host swaps composer cards. */
  originTop: number
  card: HTMLElement
  visibleSince: number | null
  /** Whether the rescue timer has been extended for a missing row. */
  waiting: boolean
  /** When the flight's own animation ended, the start of the wait's ceiling. */
  endedAt: number | null
}

/** What a flight frame reads and then writes: taken once, in the read phase. */
interface FlightMeasure {
  /** The stand-in's box, null when the shell is gone. */
  shell: DOMRect | null
  /** The destination's viewport box, the one arrival is judged in. */
  rect: DOMRect
  /** The same box in page pixels, kept above the composer while the row is covered. */
  target: DOMRect
  /** Whether the destination itself is clear of the composer. */
  uncovered: boolean
}

/** The origin is only trusted this long: an echo that appears later than this is not this submission's. */
export const CHAT_ORIGIN_TTL_MS = 1500
/**
 * The floor under the displacement limit; a screen narrower than it uses the
 * floor.
 */
export const CHAT_FLIGHT_LIMIT_FLOOR_PX = 900

/** Release hidden rows even when landing stalls or background timers are throttled. */
export const CHAT_RESCUE_MARGIN_MS = 1500

/** Keep the stand-in visible when the echo disappears before the real row mounts, with a bounded wait. */
export const CHAT_HANDOVER_WAIT_MS = 2500

/** Only an echo inside the chat flow counts: one waiting in the queue dock is another transition, not this one. */
export const CHAT_ECHO_SELECTOR = CHAT_FLOW_SELECTOR + ' ' + SUBMISSION_ECHO_SELECTOR

/** Allow the small difference between the independently typeset stand-in and real row. */
const CHAT_ARRIVED_PX = 3

/** Bound the correction wait so ongoing scroll or layout changes cannot hide a row indefinitely. */
const CHAT_ARRIVED_CEILING_MS = 500

/** What the rest of the skin reads off the entrance (ui.chatSend). */
export interface ChatSendHandle extends FeatureHandle {
  /** Whether the reader's message is still taking its place: a flight in the air, or its row growing where it landed. */
  isEntering(): boolean
  /** Put a stand-in in the air back on its row after the row moved within this frame. */
  followRow(): void
}

/* Capture before React clears the draft, observe the echo/real-row swap synchronously, and hide
   the destination without removing its layout box. No captured origin or offscreen endpoints means
   no flight; rescue and teardown must always restore hidden rows. */
export function install(_ctx: HostContext, ui: FeatureUi<typeof manifest>) {
  /** The origin captured last. */
  let origin: SendOrigin | null = null
  /** The echo rows already dealt with; the ones lying on the page at install time are included (a restored session has them). */
  const handled = new WeakSet<Element>()
  let takeoff: Takeoff | null = null
  /** The flight in progress. With the reader sending twice, the last one wins. */
  let flight: Flight | null = null
  /** When the reader last pressed to send a draft with words in it: until its echo is due, the message is on its way. */
  let pressedAt = Number.NEGATIVE_INFINITY
  /** The backstop timer. */
  let rescue = 0

  const column = conversationColumn()
  if (column !== null) {
    for (const echo of column.querySelectorAll(CHAT_ECHO_SELECTOR)) handled.add(echo)
  }

  /** Handle row replacement before paint; touchesUserRow avoids walking unchanged subtrees. */
  const onRowRecords = (records: MutationRecord[]) => {
    const entering = flight ?? takeoff
    if (entering === null || !touchesUserRow(records)) return
    const row = currentRow(entering.previous)
    if (row === null || row === entering.hidden) return
    entering.hidden.removeAttribute(CHAT_FLYING_ATTR)
    row.setAttribute(CHAT_FLYING_ATTR, '')
    entering.hidden = row
  }
  /** Stops the row watch; set only while a flight is in the air. */
  let stopRowWatch: (() => void) | null = null
  const unwatchRows = () => {
    if (stopRowWatch !== null) stopRowWatch()
    stopRowWatch = null
  }

  const settle = () => {
    const activeFlight = flight
    const row = activeFlight?.hidden ?? takeoff?.hidden
    flight = null
    takeoff = null
    unwatchRows()
    window.clearTimeout(rescue)
    rescue = 0
    // Release the real row and remove the stand-in in the same paint. Their text
    // can differ in wrapping or baseline even on matching boxes.
    activeFlight?.morph.wrapper.remove()
    row?.removeAttribute(CHAT_FLYING_ATTR)
    if (activeFlight === null) return
    activeFlight.correction?.animation.cancel()
    for (const animation of activeFlight.morph.animations) animation.cancel()
  }

  const requestFlightFrame = (activeFlight: Flight) => {
    let measured: FlightMeasure | null = null
    let progress = 0
    requestFrame({
      read() {
        if (flight !== activeFlight) return
        progress = activeFlight.morph.progress()
        measured = measureFlight(activeFlight, progress >= 1)
      },
      write() {
        if (flight !== activeFlight) return
        activeFlight.morph.compact(progress)
        if (measured !== null) followTarget(activeFlight, measured.target)
        if (progress >= 1) {
          const now = performance.now()
          activeFlight.endedAt ??= now
          if (measured === null || !measured.uncovered) {
            // A missing or covered destination cannot take the visible words.
            // The rescue stays bounded even if the row never comes into view.
            activeFlight.visibleSince = null
            if (!activeFlight.waiting) {
              activeFlight.waiting = true
              window.clearTimeout(rescue)
              rescue = window.setTimeout(settle, CHAT_HANDOVER_WAIT_MS)
            }
          } else {
            activeFlight.visibleSince ??= now
            if (arrived(measured) || now - activeFlight.visibleSince >= CHAT_ARRIVED_CEILING_MS) return settle()
          }
        }
        requestFlightFrame(activeFlight)
      },
    })
  }

  /** Mount the stand-in for the row already masked by the before-paint watch. */
  const startFlight = (entry: Takeoff) => {
    if (takeoff !== entry) return
    const { draft, hidden, previous, destination } = entry
    if (destination === null) return settle()
    const { bubble, box } = destination
    // A message the fold holds flies as the folded message it will stand as
    // (send-morph.ts's capped flight).
    const morph = startMorph(draft.snapshot, bubble, box, bubble.hasAttribute(MESSAGE_FOLD_ATTR))
    if (morph === null) return settle()
    takeoff = null
    flight = {
      morph,
      targetAt: { left: box.left, top: box.top },
      offset: { x: 0, y: 0 },
      correction: null,
      previous,
      hidden,
      originTop: draft.snapshot.box.top,
      card: draft.card,
      visibleSince: null,
      waiting: false,
      endedAt: null,
    }
    requestFlightFrame(flight)
  }

  /**
   * Wait for this submission's echo.
   *
   * Only hung up once an origin has been captured (so there are no callbacks the
   * rest of the time), and taken off the moment it is recognised, times out or
   * is given up on.
   */
  let stopEchoWatch: (() => void) | null = null
  const unwatchEcho = () => {
    if (stopEchoWatch !== null) stopEchoWatch()
    stopEchoWatch = null
  }
  const onEchoRecords = () => {
    const draft = origin
    if (draft === null) {
      unwatchEcho()
      return
    }
    if (performance.now() - draft.capturedAt > CHAT_ORIGIN_TTL_MS) {
      origin = null
      unwatchEcho()
      return
    }
    const echo = takeFreshEcho(handled)
    if (echo === null) return
    origin = null
    unwatchEcho()
    // The mutation watch owns visibility even in a heavy batch. Geometry is
    // measured in the frame pipeline, off the observer's synchronous path (D40).
    settle()
    const entry: Takeoff = { draft, previous: lastUserRow(), hidden: echo, destination: null }
    takeoff = entry
    echo.setAttribute(CHAT_FLYING_ATTR, '')
    stopRowWatch = subscribeMutations(document.body, { childList: true, subtree: true, beforePaint: true }, onRowRecords)
    rescue = window.setTimeout(settle, CHAT_FLIGHT_MS + CHAT_RESCUE_MARGIN_MS)
    requestFrame({
      read() {
        if (takeoff !== entry) return
        const bubble = userBubble(entry.hidden)
        if (bubble === null) return
        const rect = bubble.getBoundingClientRect()
        if (rect.width === 0) return
        const card = draft.snapshot.box
        const box = visibleTarget(inPageBox(rect), composerTop(draft, card.top))
        const viewport = pageViewport()
        if (sameScreen(card.left, box.left, viewport.width) && sameScreen(card.top, box.top, viewport.height)) {
          entry.destination = { bubble, box }
        }
      },
      write() { startFlight(entry) },
    })
  }

  /** Capture an origin once. Not capturing it counts as "this was not a submission", and doing nothing is always safe. */
  const captureOrigin = () => {
    // The reader's animation choice, resolved and read here rather than once
    // at install (D40): a still page is a decision the reader can change
    // without a reload, and the resolved answer is what the rest of the skin
    // reads — the media query cannot express "always play".
    if (motionReduced()) return
    // Growing into place needs no origin: the echo alone says a message was
    // sent, and snapshotting the card would only cost a clone (send-grow.ts).
    if (readPrefs().messageEnter === MESSAGE_ENTER_GROW) return
    const input = findComposerInput()
    if (input === null) return
    const card = input.closest(COMPOSER_CARD_SELECTOR)
    if (!(card instanceof HTMLElement)) return
    // An empty draft submits no message, and measuring it would only waste a clone.
    if ((input.textContent ?? '').trim() === '') return
    const snapshot = snapshotComposer(input, card)
    if (snapshot === null) return
    origin = { capturedAt: performance.now(), snapshot, card }
    if (stopEchoWatch === null) stopEchoWatch = subscribeMutations(document.body, { childList: true, subtree: true, beforePaint: true }, onEchoRecords)
  }

  /**
   * Note a press that sends a draft with words in it: Enter in the editor, or a
   * button pressed in the composer card. A host may change the composer as the
   * send starts and commit the echo a few frames later, which moves the
   * transcript down before the echo pushes it up (isEntering).
   */
  function notePress(target: EventTarget | null) {
    const input = findComposerInput()
    if (input === null || !(target instanceof Node)) return
    const pressed = input.contains(target) || (target instanceof Element && target.closest('button')?.closest(COMPOSER_CARD_SELECTOR) != null)
    if (pressed && (input.textContent ?? '').trim() !== '') pressedAt = performance.now()
  }

  /**
   * The two manual submission paths: Enter, and pressing a button inside the
   * composer card. Both run before React clears the draft, so the origin can be
   * measured. Pressing without submitting costs nothing — no echo, no flight.
   */
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.isComposing) return
    notePress(event.target)
    captureOrigin()
  }

  const onClick = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return
    if (event.target.closest(COMPOSER_CARD_SELECTOR) === null) return
    notePress(event.target)
    captureOrigin()
  }

  document.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('click', onClick, true)
  // The other answer to the same question (constants.ts MESSAGE_ENTER_MODES):
  // the message grows where it lands instead of flying, and that path needs no
  // origin snapshot at all. Both run; whichever the reader picked does the work.
  const grow = watchGrowEnter()

  /**
   * Whether the reader's message is still taking its place: pressed and its
   * echo due, a flight in the air or the row growing where it landed. The follow
   * uses this to carry the message's tail growth while it takes its place (D95).
   */
  ui.chatSend = {
    isEntering: () => takeoff !== null || flight !== null || grow.entering() || performance.now() - pressedAt < CHAT_ORIGIN_TTL_MS,
    /**
     * The follow's slide moves the row in the frame's size reports, after the
     * frame's own read placed the stand-in: placed again here, the two paint
     * together instead of a frame apart.
     */
    followRow: () => {
      const activeFlight = flight
      if (activeFlight === null) return
      const measured = measureFlight(activeFlight, false)
      if (measured !== null) followTarget(activeFlight, measured.target)
    },
  }

  return () => {
    delete ui.chatSend
    document.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('click', onClick, true)
    grow.stop()
    unwatchEcho()
    unwatchRows()
    origin = null
    pressedAt = Number.NEGATIVE_INFINITY
    settle()
  }
}

function composerTop(owner: SendOrigin | Flight, originTop: number) {
  if (!owner.card.isConnected) {
    const replacement = findComposerCard()
    if (replacement === null || replacement.closest(`[${CHAT_SEND_GHOST_ATTR}]`) !== null) return originTop
    owner.card = replacement
  }
  const box = owner.card.getBoundingClientRect()
  return box.width === 0 ? originTop : inPageBox(box).top
}

/** The follow slide can draw a new row below the composer for a few frames (D95). */
function visibleTarget(box: DOMRect, fieldTop: number, height = box.height) {
  const top = Math.min(box.top, fieldTop - height)
  return top !== box.top ? new DOMRect(box.left, top, box.width, box.height) : box
}

/** Read one frame's geometry before writing the correction (D40). */
function measureFlight(value: Flight, checkArrival: boolean): FlightMeasure | null {
  if (!value.hidden.isConnected) return null
  const bubble = userBubble(value.hidden)
  if (bubble === null) return null
  const rect = bubble.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return null
  const box = inPageBox(rect)
  const shell = checkArrival ? value.morph.shell.getBoundingClientRect() : null
  const fieldTop = composerTop(value, value.originTop)
  const height = shell === null ? box.height : Math.max(box.height, inPageBox(shell).height)
  return { shell, rect, target: visibleTarget(box, fieldTop, height), uncovered: box.bottom <= fieldTop }
}

function arrived({ shell, rect }: FlightMeasure) {
  return shell !== null && Math.max(
    Math.abs(shell.left - rect.left), Math.abs(shell.top - rect.top),
    Math.abs(shell.right - rect.right), Math.abs(shell.bottom - rect.bottom),
  ) < CHAT_ARRIVED_PX
}

function translate(offset: Offset): string {
  return `translate(${offset.x}px, ${offset.y}px)`
}

/** Sample the current compositor offset without reading style or layout (D40). */
function currentOffset(value: Flight): Offset {
  const correction = value.correction
  if (correction === null) return value.offset
  if (correction.animation.playState === 'finished') return value.offset
  const u = correction.animation.effect?.getComputedTiming().progress ?? 0
  const { from } = correction
  return {
    x: from.x + (value.offset.x - from.x) * u,
    y: from.y + (value.offset.y - from.y) * u,
  }
}

/** Retarget the outer layer; the mover and its shape keep their original clock. */
function followTarget(value: Flight, box: DOMRect) {
  // The column temporarily moves the pinned row down before it glides up
  // (D95). A downward correction runs faster than the take-off and would
  // push the bubble below the draft. Follow any remaining drop after travel.
  const dy = box.top - value.targetAt.top
  const next = { x: box.left - value.targetAt.left, y: value.endedAt === null ? Math.min(0, dy) : dy }
  if (next.x === value.offset.x && next.y === value.offset.y) return
  const wrapper = value.morph.wrapper
  const from = currentOffset(value)
  value.correction?.animation.cancel()
  value.correction = null
  value.offset = next
  wrapper.style.transform = translate(next)
  if (from.x === next.x && from.y === next.y) return
  // Backwards fill keeps the old position even before the new WAAPI start time.
  // Inline transform takes over at the same endpoint when the correction ends.
  const animation = wrapper.animate([{ transform: translate(from) }, { transform: translate(next) }], {
    duration: CHAT_LANDING_MS,
    easing: motionEase('--dsh-claude-ease-out'),
    fill: 'backwards',
  })
  value.correction = { animation, from }
}

/**
 * Are the two ends still on one screen?
 *
 * The screen's extent is read from the viewport on that axis (the floor is
 * CHAT_FLIGHT_LIMIT_FLOOR_PX): while both boxes are still on the screen the
 * flight is visible, and with one end off it the stand-in would vanish at the
 * edge and the message would look like it appeared out of nothing, so it does
 * not fly.
 */
export function sameScreen(start: number, end: number, viewportExtent: number) {
  return Math.abs(start - end) <= Math.max(CHAT_FLIGHT_LIMIT_FLOOR_PX, viewportExtent)
}
