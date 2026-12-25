import { subscribeMutations } from '@dsh-claude-style/engine/bus'
import { requestFrame } from '@dsh-claude-style/engine/frame'
import { CHAT_FLYING_ATTR, MESSAGE_ENTER_GROW, MESSAGE_FOLD_ATTR } from '../../constants'
import { motionReduced, readPrefs, subscribePrefs } from '../../core/prefs'
import { observeSendPress, sendPressRecent } from '../../shared/send-press'
import { CHAT_HANDOVER_WAIT_MS, currentRow, lastUserRow, takeFreshEcho, touchesUserRow } from '../../shared/send-rows'
import { startMorph } from './send-morph'
import { watchGrowEnter } from './send-grow'
import { CHAT_FLIGHT_MS, CHAT_LANDING_MS, chatSendMorphProgress, chatSendRiseProgress } from './send-shape'
import { CHAT_SEND_GHOST_ATTR, snapshotComposer } from './send-snapshot'
import { COMPOSER_CARD_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { userBubble } from '@dsh-claude-style/engine/chat-dom'
import { findComposerCard, findComposerInput, observeSession } from '@dsh-claude-style/engine/host'
import { motionEase } from '../../shared/motion'
import { inPageBox, pageViewport, pageZoomFactor } from '../../shared/page-zoom'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { FeatureHandle } from '@dsh-claude-style/engine/scheduler'
import type { FeatureUi } from '../../core/feature'
import type manifest from './send-flight.manifest'
import type { ComposerSnapshot } from './send-snapshot'

/** A submission's origin: the composer card read at the press. */
interface SendOrigin {
  snapshot: ComposerSnapshot
  card: HTMLElement
  mascot: DOMRect | null
}

interface Takeoff {
  draft: SendOrigin
  followsSlide: boolean
  previous: HTMLElement | null
  hidden: HTMLElement
  destination: { bubble: HTMLElement, box: DOMRect, obstacle: DOMRect | null } | null
}

interface Offset {
  x: number
  y: number
}

/** One flight in progress. */
interface Flight {
  morph: NonNullable<ReturnType<typeof startMorph>>
  /** The endpoint baked into the mover's compositor frames. */
  targetAt: { left: number, top: number }
  offset: Offset
  followsSlide: boolean
  correction: { animation: Animation, from: Offset } | null
  previous: HTMLElement | null
  hidden: HTMLElement
  /** Take-off edge, used while the host swaps composer cards. */
  originTop: number
  card: HTMLElement
  visibleSince: number | null
  /** Whether the rescue timer has been extended for a missing row. */
  waiting: boolean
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

/**
 * The floor under the displacement limit; a screen narrower than it uses the
 * floor.
 */
export const CHAT_FLIGHT_LIMIT_FLOOR_PX = 900

/** Release hidden rows even when landing stalls or background timers are throttled. */
export const CHAT_RESCUE_MARGIN_MS = 1500

/** Allow the small difference between the independently typeset stand-in and real row. */
const CHAT_ARRIVED_PX = 3

/** Bound the correction wait so ongoing scroll or layout changes cannot hide a row indefinitely. */
const CHAT_ARRIVED_CEILING_MS = 500

/** What the rest of the skin reads off the entrance (ui.chatSend). */
export interface ChatSendHandle extends FeatureHandle {
  /** Follow carries layout changes from the press through possible late growth (D118). */
  isEntering(): boolean
  /** Records can join the moving bubble; the waiting line needs its landing. */
  isAnimating(): boolean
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
  /** The backstop timer. */
  let rescue = 0
  let cancelFrame: (() => void) | null = null
  takeFreshEcho(handled)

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
    cancelFrame?.()
    cancelFrame = null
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
    cancelFrame = requestFrame({
      read() {
        if (flight !== activeFlight) return
        progress = activeFlight.morph.progress()
        measured = measureFlight(activeFlight, progress >= 1)
      },
      write() {
        if (flight !== activeFlight) return
        if (!activeFlight.morph.shell.isConnected || activeFlight.morph.travel.playState === 'idle') return settle()
        activeFlight.morph.compact(progress)
        if (measured !== null) followTarget(activeFlight, measured.target, progress)
        if (progress >= 1) {
          const now = performance.now()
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
    const { bubble, box, obstacle } = destination
    // A message the fold holds flies as the folded message it will stand as
    // (send-morph.ts's capped flight).
    const morph = startMorph(draft.snapshot, bubble, box, bubble.hasAttribute(MESSAGE_FOLD_ATTR), obstacle)
    if (morph === null) return settle()
    // Clearing a multiline draft lowers the composer. Keep the hands on its
    // original edge at take-off and ease to the new one as the bubble lifts.
    // The independent translate leaves the drag spring's transform intact.
    const mascot = ui.mascot?.flightObstacle()
    if (mascot && obstacle && draft.mascot) {
      const x = draft.mascot.left - obstacle.left
      const y = draft.mascot.top - obstacle.top
      if (x || y) {
        morph.animations.push(mascot.animate([{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], {
          duration: CHAT_FLIGHT_MS, easing: motionEase('--dsh-claude-ease-out'), fill: 'backwards',
        }))
      }
    }
    takeoff = null
    flight = {
      morph,
      targetAt: { left: box.left, top: box.top },
      offset: { x: 0, y: 0 },
      followsSlide: entry.followsSlide,
      correction: null,
      previous,
      hidden,
      originTop: draft.snapshot.box.top,
      card: draft.card,
      visibleSince: null,
      waiting: false,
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
    if (draft === null || !sendPressRecent()) {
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
    const entry: Takeoff = { draft, followsSlide: false, previous: lastUserRow(), hidden: echo, destination: null }
    takeoff = entry
    echo.setAttribute(CHAT_FLYING_ATTR, '')
    stopRowWatch = subscribeMutations(document.body, { childList: true, subtree: true, beforePaint: true, skipQuiet: true }, onRowRecords)
    rescue = window.setTimeout(settle, CHAT_FLIGHT_MS + CHAT_RESCUE_MARGIN_MS)
    cancelFrame = requestFrame({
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
          const obstacle = ui.mascot?.flightObstacle()?.getBoundingClientRect()
          entry.destination = { bubble, box, obstacle: obstacle?.width ? inPageBox(obstacle) : null }
        }
      },
      write() { startFlight(entry) },
    })
  }

  const stopPress = observeSendPress(() => {
    origin = null
    if (motionReduced() || readPrefs().messageEnter === MESSAGE_ENTER_GROW) return
    const input = findComposerInput()
    if (input === null) return
    const card = input.closest(COMPOSER_CARD_SELECTOR)
    if (!(card instanceof HTMLElement)) return
    const snapshot = snapshotComposer(input, card)
    if (snapshot === null) return
    const mascot = ui.mascot?.flightObstacle()?.getBoundingClientRect()
    origin = { snapshot, card, mascot: mascot?.width ? inPageBox(mascot) : null }
    if (stopEchoWatch === null) stopEchoWatch = subscribeMutations(document.body, { childList: true, subtree: true, beforePaint: true, skipQuiet: true }, onEchoRecords)
  })

  const grow = watchGrowEnter(handled)
  const cancelEntrance = () => {
    unwatchEcho()
    origin = null
    settle()
    grow.reset()
    takeFreshEcho(handled)
  }
  const entranceMode = () => motionReduced() ? null : readPrefs().messageEnter
  let mode = entranceMode()
  const stopPrefs = subscribePrefs(() => {
    const next = entranceMode()
    if (next === mode) return
    mode = next
    cancelEntrance()
  })
  const stopSession = observeSession(() => {
    // The press observer runs first and retains only the press that creates a session (D91).
    if (!sendPressRecent()) cancelEntrance()
  })
  const isAnimating = () => takeoff !== null || flight !== null || grow.entering()
  ui.chatSend = {
    isEntering: () => sendPressRecent() || isAnimating(),
    isAnimating,
    /**
     * The follow's slide moves the row in the frame's size reports, after the
     * frame's own read placed the stand-in: placed again here, the two paint
     * together instead of a frame apart.
     */
    followRow: () => {
      if (takeoff !== null) takeoff.followsSlide = true
      const activeFlight = flight
      if (activeFlight === null) return
      activeFlight.followsSlide = true
      const progress = activeFlight.morph.progress()
      const measured = measureFlight(activeFlight, false)
      activeFlight.correction?.animation.cancel()
      activeFlight.correction = null
      if (measured !== null) followTarget(activeFlight, measured.target, progress)
    },
  }

  return () => {
    delete ui.chatSend
    stopPress()
    stopSession()
    stopPrefs()
    grow.stop()
    unwatchEcho()
    origin = null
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

/** The follow slide can draw a new row below the composer for a few frames (D118). */
function visibleTarget(box: DOMRect, fieldTop: number, height = box.height, blend = 0) {
  const edge = fieldTop - height
  // A long scroll brings the destination through the composer at speed.
  // Round that corner with a quadratic tangent to both the edge and the
  // moving row. The band closes by handover, even for a tall folded draft.
  const gap = edge - box.top
  const top = Math.abs(gap) < blend ? edge - (gap + blend) ** 2 / (4 * blend) : Math.min(box.top, edge)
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
  const blend = value.followsSlide ? Math.min(height, value.card.offsetHeight) * 4 * (1 - value.morph.progress()) : 0
  const target = visibleTarget(box, fieldTop, height, blend)
  if (shell !== null && value.followsSlide) {
    // The read still sees the previous wrapper translation. Judge handover
    // at this frame's full travel so a moving column need not slow to a stop.
    const zoom = pageZoomFactor()
    shell.x += (target.left - value.targetAt.left - value.offset.x) * zoom
    shell.y += (target.top - value.targetAt.top - value.offset.y) * zoom
  }
  return { shell, rect, target, uncovered: box.bottom <= fieldTop }
}

function arrived({ shell, rect }: FlightMeasure) {
  return shell !== null && Math.max(
    Math.abs(shell.left - rect.left), Math.abs(shell.top - rect.top),
    Math.abs(shell.right - rect.right), Math.abs(shell.bottom - rect.bottom),
  ) < CHAT_ARRIVED_PX
}

/** The column already eases its own displacement (D118). Weight its current
 * endpoint by the mover's two curves so the shell and words travel together. */
function followTarget(value: Flight, box: DOMRect, progress: number) {
  const { wrapper } = value.morph
  const dx = box.left - value.targetAt.left
  // A distant tail pin can put even the clamped row below the draft. An
  // independent correction can travel faster than the rise, so defer drops.
  const limit = value.followsSlide ? value.originTop : value.targetAt.top
  const top = progress < 1 ? Math.min(box.top, limit) : box.top
  const dy = top - value.targetAt.top
  const x = value.followsSlide ? dx * chatSendMorphProgress(progress) : dx
  const y = value.followsSlide ? dy * chatSendRiseProgress(progress) : dy
  if (x === value.offset.x && y === value.offset.y) return
  const previous = value.offset
  value.offset = { x, y }
  const transform = `translate(${x}px, ${y}px)`
  wrapper.style.transform = transform
  if (value.followsSlide) return

  // With column motion off, each host pin is a discrete step. Spend the
  // remaining flight time moving from the painted offset to that new pin.
  const prior = value.correction
  const t = prior?.animation.effect?.getComputedTiming().progress ?? 1
  const from = prior === null ? previous : {
    x: prior.from.x + (previous.x - prior.from.x) * t,
    y: prior.from.y + (previous.y - prior.from.y) * t,
  }
  prior?.animation.cancel()
  const animation = wrapper.animate([{ transform: `translate(${from.x}px, ${from.y}px)` }, { transform }], {
    duration: progress < 1 ? Math.min(CHAT_LANDING_MS, (1 - progress) * CHAT_FLIGHT_MS) : CHAT_LANDING_MS,
    easing: motionEase('--dsh-claude-ease-out'),
    fill: 'backwards',
  })
  animation.startTime = document.timeline.currentTime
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
