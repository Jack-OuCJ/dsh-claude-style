import { CHAT_RUNNING_SELECTOR, CONVERSATION_SCROLL_SELECTOR, DISCLOSURE_HEADER_SELECTOR, DISCLOSURE_ROW_SELECTOR, EXPANDED_ATTRIBUTE, FOLLOWING_TAIL_SELECTOR, PROCESS_BODY_SELECTOR, PROCESS_EXPANDED_MODE_ATTRIBUTE, SHIMMER_SELECTOR, STREAMING_SELECTOR, THINK_ROW_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { observeMarker, observeMatches, observeSize } from '@dsh-claude-style/engine/bus'
import { requestFrame } from '@dsh-claude-style/engine/frame'
import { conversationColumn, followingScroller, tailGap } from '@dsh-claude-style/engine/chat-dom'
import { readerScrollPosition, readerScrollRevision, SCROLL_EASE_LEAD_PX, submissionArrivedWithin, writeScroll } from '@dsh-claude-style/engine/scroll-owner'
import { FOLLOW_HOLD_ATTR, WAIT_ARRIVAL_ATTR, WAIT_STAGE } from '../../constants'
import { motionReduced } from '../../core/prefs'
import { motionEase, motionEaseAt, motionMs } from '../../shared/motion'
import { createContextStop } from './context-stop'
import { HISTORY_MOUNT } from '../../shared/chat-history'
import { observeSession } from '@dsh-claude-style/engine/host'
import { initialStreamArrival, nextStreamArrival } from './stream-arrival'

/** Content is streaming: the host writes both marks, and only then is there a follow to lose. */
const FOLLOW_RUNNING_SELECTOR = STREAMING_SELECTOR + ', ' + SHIMMER_SELECTOR

/** The curve the stream's slide travels on; its own reading of it has to match (shared/motion.ts). */
const GLIDE_TOKEN = '--dsh-claude-ease-glide'

/**
 * How long the column stands where it was after the composer shrank under a
 * press that sends, waiting for the echo (holdForEcho). The echo answers the
 * press within a round trip to the host; a shrink with no echo by then was the
 * reader editing the draft, and the column comes down to the end.
 */
const PRESS_HOLD_MS = 1000

/**
 * How long after a submission row mounts a growth is that row's own commit: the
 * size report follows the commit in the next frame, and a busy page can stretch
 * that frame well past its usual length.
 */
const ARRIVAL_COMMIT_MS = 100

interface Slide {
  from: number
  duration: number
  holdMs: number
  arrival: boolean
  arrivalEnds: number
  /** Initial derivative in normalized time. Ordinary stream pieces use the glide token. */
  slope?: number
}

// The time coordinates at one and two thirds make the cubic's parameter
// equal to elapsed time. Its two tangents are the incoming speed and zero.
function arrivalSpeed(slide: Slide, t: number) {
  if (slide.slope === undefined || t >= 1) return 0
  return (1 - t) * (6 * t + slide.slope * (1 - 3 * t)) * slide.from / slide.duration
}

// ---------- the stream slide (D118) ----------
//
// While work is streaming and the reader is at the end, the host follows by
// writing the end outright the moment content grows, so the text above the
// last line would be pushed up in one frame on every burst. The host's write
// stands; in the same frame, before it paints, the column is put back down by
// the growth and slid to rest on the compositor. No position is written and
// no layout is asked for: the host's follow stays on through the stream. When
// growth arrives too densely for a glide to show, the host's position stands
// until the output slows (D118).

/** The slide as the guard asks for it; every variable of the slide stays in this file's closure. */
export interface StreamSlide {
  /** Bring the size subscription onto the current column. */
  sync(): void
  /** End the running slide where it is, before its offset outlives the state it was measured in. */
  stop(): void
  /** Carry a retained list's last offset through the stop commit (D118). */
  endTurn(): void
  /** Read in the shared frame, before this frame's size delivery (D40). */
  isMoving(): boolean
  /** Keep or drop the door's hold mark for the height change now in flight. */
  holdCheck(): void
  /** After a page change while the reader's message is on its way, look for the position dropping before the next frame paints. */
  watchDrop(): void
  release(): void
}

function blockSize(entry: ResizeObserverEntry) {
  const size = entry.borderBoxSize
  return size !== undefined && size.length > 0 ? size[0].blockSize : entry.contentRect.height
}

/**
 * Build the stream slide: the size subscription it reads growth from, the
 * animations it starts and ends, and the hold mark a door keeps on the column
 * while it rolls.
 *
 * @param options.foldBusy - whether a fold glide is animating a height right now.
 * @param options.submissionEntering - whether the reader's own message is still
 *     taking its place: the tail growth its arrival brings is slid like a
 *     streamed piece.
 * @param options.readerAway - whether the reader is holding the conversation
 *     right now; the guard asks the same question, so the answer is handed in.
 * @param options.slideStarted - told when a slide has just moved the column,
 *     before the frame paints, for what is placed on the column's rows.
 */
export function createStreamSlide(options: { foldBusy: () => boolean, submissionEntering: () => boolean, readerAway: () => boolean, slideStarted: () => void }): StreamSlide {
  const { foldBusy, submissionEntering, readerAway, slideStarted } = options
  const contextStop = createContextStop()
  /** The flow column the slide reads growth from. */
  let column: HTMLElement | null = null
  let stopSize: (() => void) | null = null
  /** Stops the scroll listener on `column`'s scroller. */
  let stopScroll: (() => void) | null = null
  /** Whether the size subscription's first report for the current column has been taken as its baseline. */
  let armed = false
  /** The column's height as the slide last saw it; the growth a frame is measured against. */
  let height = 0
  /** The same height as a measured box reads it (viewport pixels, page zoom included), for the scroll and drop watches. */
  let boxHeight = 0
  /** The scroller position after the previous resize batch; null until the first report. */
  let lastScrollTop: number | null = null
  /** The held position's revision at that batch: new travel alone may use the owner's absolute position. */
  let lastReaderRevision = 0
  /** When the last growth arrived. */
  let grewAt = 0
  /** The smoothed gap before it and whether that pace skips the glide (D118). */
  let arrival = initialStreamArrival
  // The first streamed row still has the entrance to carry, even when the
  // echo's own slide finished during the wait for an answer (D118).
  let awaitingFirstPiece = false
  // Only while the status opens: its own height already moves the host pin.
  let openingHeight: number | null = null
  // Even a collapsed status is replaced by the turn's footer, potentially
  // long after both submission and streaming marks have disappeared.
  let hasLocalStatus = false
  /**
   * The slide running now: the column's, the counter-slides on stuck chrome,
   * the distance they started from, their duration, whether it carries the
   * arrival of the reader's own message, and for a streamed piece the timeline
   * time the arrival before it glides until (startDuration). A slide that holds
   * its distance first (holdForEcho) spends `holdMs` of its duration standing.
   */
  let glide: (Slide & { column: Animation, counters: Animation[], syncPin(): void }) | null = null
  /** The column the hold mark (FOLLOW_HOLD_ATTR) is on, or null while no door holds it. */
  let heldColumn: HTMLElement | null = null

  /**
   * The live turn's own row and thinking rows, kept current by the bus (D40):
   * the stream slide counter-slides both the bottom waiting row and any top-stuck
   * expanded thinking header so neither jumps while the column glides (D118).
   */
  const runningRows = observeMatches<HTMLElement>(CHAT_RUNNING_SELECTOR, () => glide?.syncPin())
  const runningRow = (flow: HTMLElement) => runningRows.all().find(item => flow.contains(item))
  /**
   * Thinking rows the reader has open, kept current as the attribute arrives and
   * leaves (D40). The counter-slide is for an open row's stuck header; a closed
   * row was never part of it, and walking every thinking row of a long
   * transcript on each growth is that transcript's size paid per streamed piece.
   */
  const openThinkRows = observeMarker<HTMLElement>(`${THINK_ROW_SELECTOR}[${EXPANDED_ATTRIBUTE}]`)
  /**
   * Whether content is arriving right now: the mark the host writes while it
   * streams. It rides the newest block — the answer the flow is writing — so
   * the query starts from the end of the column; a mark standing anywhere else
   * is read off the bus's registry, which hears the attribute arrive, so the
   * transcript is never walked for it. The shimmer on the turn's status line
   * stands from the moment a message is sent; `selector` narrows the question
   * to text actually streaming (STREAMING_SELECTOR).
   */
  const runningMarks = observeMarker<HTMLElement>(FOLLOW_RUNNING_SELECTOR)
  const streaming = (selector = FOLLOW_RUNNING_SELECTOR) => {
    const flow = column
    if (flow === null) return false
    let block = flow.lastElementChild
    for (let at = 0; at < 3 && block !== null; at += 1, block = block.previousElementSibling) {
      if (block.querySelector(selector) !== null) return true
    }
    return runningMarks.all().some((mark) => flow.contains(mark) && mark.matches(selector))
  }

  /** A late list can arrive after the send window; the stopped titles arrive
   * after the host removes the running mark (D118). */
  const slideWanted = (flow: HTMLElement, records: boolean) => {
    // The reader's animation choice means "no animation": nothing to slide.
    if (motionReduced()) return false
    // The reader's own message arriving grows the tail in several commits
    // before any piece streams: its echo, the row that replaces it with the
    // turn's first rows, then the answer's first block. The host pins each one
    // outright, so the transcript above would jump once per commit; each is slid
    // like a streamed piece and the transcript glides up in one direction. The
    // entrance reads the row's box with the offset included (send-flight.ts's
    // measureFlight), so a flight keeps landing on the row.
    if (!records && !submissionEntering() && !streaming()) return false
    if (readerAway()) return false
    if (foldBusy()) return false
    // The host's own mark that it follows the end, an attribute read: without
    // it this frame's growth was not pinned, and sliding would move content
    // that never went up.
    return flow.closest(FOLLOWING_TAIL_SELECTOR) !== null
  }

  /** End the running slide where it is: the column and its counter-slid elements land at rest together. */
  const stopSlide = () => {
    if (glide === null) return
    glide.column.cancel()
    for (const counter of glide.counters) counter.cancel()
    glide = null
  }

  /** Sample the composited position and tangent on the same clock (D118). */
  const carried = () => {
    if (glide === null || glide.column.playState === 'idle') return { distance: 0, speed: 0 }
    const elapsed = Number(glide.column.currentTime ?? 0)
    const t = (elapsed - glide.holdMs) / (glide.duration - glide.holdMs)
    if (t >= 1) return { distance: 0, speed: 0 }
    // Only the composer hold uses keyframe easing rather than effect easing.
    const progress = glide.holdMs ? motionEaseAt(GLIDE_TOKEN, Math.max(0, t))
      : glide.column.effect?.getComputedTiming().progress ?? 0
    return { distance: glide.from * (1 - progress), speed: arrivalSpeed(glide, t) }
  }

  /**
   * How long this slide may run (D118). A piece of an answer arriving at a
   * provider's pace lands well inside the slide token, and a slide still moving
   * when the next piece lands starts its restart from a distance it had not paid
   * back yet: the column is drawn further below the tail with every piece until
   * it stands at the longest stretch a slide carries. The gap the last two
   * pieces kept is the time this one has before the next, so the slide is timed
   * to that; the token stays the ceiling for an answer slow enough for the
   * glide to settle between pieces.
   */
  const slideDuration = () => {
    const longest = motionMs('--dsh-claude-duration-slide')
    if (arrival.every === 0) return longest
    return Math.min(longest, Math.max(arrival.every, 1))
  }

  /**
   * How long a slide starting now runs, and until when an arrival glides. The
   * reader's own message arrives in a few commits tens of milliseconds apart,
   * each a whole row tall (its echo, the row replacing it with the turn's first
   * rows): timed to that gap, a commit would cross its height in two or three
   * frames, so an arrival takes the whole token. A streamed piece keeps the pace
   * (slideDuration), but not shorter than the latest arrival's glide still has:
   * the pace taking over would otherwise cross the distance the arrival carries
   * in a frame or two. Arrivals use this frame's timeline time; an effect
   * still pending on the compositor has its full duration left.
   */
  const startDuration = (arrival: boolean) => {
    if (arrival) return { duration: motionMs('--dsh-claude-duration-slide'), arrivalEnds: 0 }
    const now = Number(document.timeline.currentTime)
    let arrivalEnds = 0
    if (glide !== null) {
      const startedAt = glide.column.startTime
      arrivalEnds = !glide.arrival ? glide.arrivalEnds : (startedAt === null ? now : Number(startedAt)) + glide.duration
    }
    return { duration: Math.max(slideDuration(), arrivalEnds - now), arrivalEnds }
  }

  /** Expanded thinking headers currently stuck against the outer scroller's top edge (D118). */
  const stuckThinkHeaders = (flow: HTMLElement, scroller: Element | null): HTMLElement[] => {
    if (scroller === null) return []
    const found: HTMLElement[] = []
    let scrollerTop: number | null = null
    const all = openThinkRows.all()
    for (let i = all.length - 1; i >= 0; i -= 1) {
      const think = all[i]
      if (!flow.contains(think)) continue
      // Inside a capped process body, the whole body glides as one box with the column.
      const processBody = think.closest(PROCESS_BODY_SELECTOR)
      if (processBody !== null && processBody.closest(`[${PROCESS_EXPANDED_MODE_ATTRIBUTE}]`) === null) continue
      const header = think.querySelector<HTMLElement>(DISCLOSURE_HEADER_SELECTOR)
        ?? think.querySelector<HTMLElement>(DISCLOSURE_ROW_SELECTOR)
      if (header === null || getComputedStyle(header).position !== 'sticky') continue
      if (scrollerTop === null) scrollerTop = scroller.getBoundingClientRect().top
      const rowRect = think.getBoundingClientRect()
      const headerRect = header.getBoundingClientRect()
      if (rowRect.top < scrollerTop - 0.5
        && rowRect.bottom > scrollerTop + headerRect.height + 0.5
        && Math.abs(headerRect.top - scrollerTop) <= 2) {
        found.push(header)
      }
    }
    return found
  }

  /**
   * Put the column back down by this frame's growth and slide it to rest.
   *
   * One replace-mode animation at a time: an additive one stays off the
   * compositor (D118), so a new growth restarts from the distance still carried
   * — up to the longest stretch a slide carries, so a burst is glided as far as
   * that and no farther. Its length follows the pace the pieces arrive at, so
   * the distance carried never outgrows one piece.
   */
  const startSlide = (flow: HTMLElement, scroller: Element | null, grew: number, arrival: boolean) => {
    const { distance, speed } = carried()
    const from = Math.min(SCROLL_EASE_LEAD_PX, distance + grew)
    const phase = flow.getAttribute(WAIT_ARRIVAL_ATTR)
    const { duration, arrivalEnds } = grew < 0 && glide
      ? { duration: glide.duration - Number(glide.column.currentTime), arrivalEnds: glide.arrivalEnds }
      : phase === WAIT_STAGE.message && arrival && !streaming(STREAMING_SELECTOR)
        ? { duration: motionMs('--dsh-claude-duration-enter'), arrivalEnds: 0 }
        : startDuration(arrival)
    const slide: Slide = { from, duration, holdMs: 0, arrival, arrivalEnds }
    if (from > 0 && (arrival || phase !== null || arrivalEnds > Number(document.timeline.currentTime))) {
      // Keep the first control point inside the remaining distance. When the
      // new target is very close, reach it sooner rather than overshooting it.
      if (speed > 0) slide.duration = Math.min(duration, 3 * from / speed)
      slide.slope = speed * slide.duration / from
    }
    animateSlide(flow, scroller, slide)
  }

  /** One clock for the column and its inverse transforms, including the composer hold. */
  const animateSlide = (flow: HTMLElement, scroller: Element | null, slide: Slide) => {
    stopSlide()
    const { from, duration, holdMs } = slide
    const headers = stuckThinkHeaders(flow, scroller)
    // A held slide stands on a linear clock, and its glide keeps the curve as
    // the easing of its last stretch.
    const frames = (offset: number): Keyframe[] => holdMs === 0
      ? [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0px)' }]
      : [
          { transform: `translateY(${offset}px)` },
          { transform: `translateY(${offset}px)`, offset: holdMs / duration, easing: motionEase(GLIDE_TOKEN) },
          { transform: 'translateY(0px)' },
        ]
    const timing = holdMs ? { duration, easing: 'linear' }
      : { duration, easing: motionEase(slide.slope === undefined ? GLIDE_TOKEN : '--dsh-claude-ease-arrival', slide.slope) }
    const columnSlide = flow.animate(frames(from), timing)
    // Starting a replacement on the next compositor tick would hold the
    // sampled position for a frame and lose the velocity at the join.
    if (slide.slope !== undefined) columnSlide.startTime = document.timeline.currentTime
    const counter = (element: HTMLElement) => {
      const animation = element.animate(frames(-from), timing)
      if (columnSlide.startTime !== null) animation.startTime = columnSlide.startTime
      return animation
    }
    const counters = headers.map(counter)
    // The pin cancels the slide caused by late records (D118).
    let pinned: HTMLElement | undefined
    const syncPin = () => {
      const row = runningRow(flow)
      if (row === pinned) return
      if (pinned !== undefined) counters.pop()?.cancel()
      pinned = row
      if (row === undefined) return
      counters.push(counter(row))
    }
    syncPin()
    const running = { column: columnSlide, counters, syncPin, ...slide }
    columnSlide.onfinish = columnSlide.oncancel = () => {
      if (glide === running) stopSlide()
    }
    glide = running
    slideStarted()
  }

  /**
   * Hold the column where the reader saw it when the position drops under a
   * press that sends, before the host commits the echo: a host that clears the
   * draft at the press lowers the position as the composer shrinks, which would
   * move the transcript down only for the echo to push it back up a few frames
   * later. Held up by that drop, the column stands until the echo's growth
   * carries it (onResize); without an echo it comes down after PRESS_HOLD_MS.
   */
  const holdForEcho = (flow: HTMLElement, scroller: Element, dropped: number) => {
    const from = Math.max(-SCROLL_EASE_LEAD_PX, carried().distance - dropped)
    const glideMs = motionMs('--dsh-claude-duration-slide')
    animateSlide(flow, scroller, { from, duration: PRESS_HOLD_MS + glideMs, holdMs: PRESS_HOLD_MS, arrival: false, arrivalEnds: 0 })
  }

  /** Take the hold mark off the column carrying it. */
  const releaseHold = () => {
    if (heldColumn === null) return
    heldColumn.removeAttribute(FOLLOW_HOLD_ATTR)
    heldColumn = null
  }

  /**
   * Put the hold mark on the column while a door rolls. A door's height change
   * reads to the host as a reader who left the tail, so the host takes
   * data-chat-following-tail away; the waiting line's pin waits for that
   * attribute (features/chat-wait/chat-wait.css), and this mark keeps the pin
   * standing until the fold hands the follow back (holdCheck).
   */
  const markHold = (flow: HTMLElement) => {
    if (heldColumn === flow) return
    releaseHold()
    flow.setAttribute(FOLLOW_HOLD_ATTR, '')
    heldColumn = flow
  }

  const releaseColumn = () => {
    stopDropWatch?.()
    stopSize?.()
    stopScroll?.()
    stopDropWatch = stopSize = stopScroll = null
    releaseHold()
    stopSlide()
    contextStop.reset()
    column = null
  }

  /**
   * Watch the flow column the slide reads growth from; a session switch
   * replaces it.
   *
   * The size subscription is made anew for every column, after the host's.
   * Resize observer callbacks run in the order the observers were made, and
   * the host makes the one it pins the end from when it mounts the column
   * (ChatViewport.attach). Subscribed `afterHost` once the column is there
   * (D40), this one runs after the pin in the same frame and puts the column
   * back down before it paints; one made at install would run first, and every
   * pin would paint.
   *
   * The column's height is not read here: this runs in the batch's own
   * callback, when the host has just mounted the whole tree, and an
   * `offsetHeight` read forces that dirty tree to lay out again. The
   * subscription's first report is the baseline instead.
   *
   * The scroller's own scrolls keep the position a later growth is measured
   * from (onScroll): the reader's travel and the host's pins for a draft
   * growing a line or the window changing height move it without the column
   * changing size.
   */
  const sync = () => {
    // The session broadcast invalidates even a connected column (D91).
    if (column?.isConnected) return
    releaseColumn()
    const flow = conversationColumn()
    if (flow === null) return
    column = flow
    armed = false
    height = 0
    lastScrollTop = null
    lastReaderRevision = 0
    // A new column is a new conversation: the pace the old one streamed at is
    // no reading of how fast this one's pieces arrive (D118).
    grewAt = 0
    arrival = initialStreamArrival
    awaitingFirstPiece = false
    openingHeight = null
    hasLocalStatus = false
    stopSize = observeSize(flow, onResize, { afterHost: true })
    const scroller = flow.closest(CONVERSATION_SCROLL_SELECTOR)
    if (scroller === null) return
    scroller.addEventListener('scroll', onScroll, { passive: true })
    stopScroll = () => scroller.removeEventListener('scroll', onScroll)
  }

  /**
   * Keep the door's hold mark on the column while a door rolls: the door takes
   * the host's follow away until the fold hands it back (fold-glide-parts.ts),
   * and the tail is still followed, so the pin's mark stands through the door.
   */
  const holdCheck = () => {
    if (foldBusy() && !readerAway()) {
      sync()
      if (column !== null) markHold(column)
      return
    }
    releaseHold()
  }

  /**
   * Put this frame's growth back under a reader who holds the conversation.
   *
   * The host's own follow pins the end on every growth while its mark stands,
   * and a finger pressed on the screen sends no scroll of its own: nothing puts
   * the host into its sampling window, so nothing stands its pin down, and the
   * position the reader held moves one growth per burst. The slide is refused
   * while the reader holds, so this is the one writer left for it. A position
   * away from the end is the reader's own and stays where the reader put it.
   * The echo of the reader's own message releases the hold (scroll-owner.ts).
   */
  const holdGrowth = (flow: HTMLElement, previousScrollTop: number | null, readerMoved: boolean) => {
    const scroller = followingScroller(flow)
    if (scroller === null || tailGap(scroller) > 0.5) return
    if (foldBusy()) return
    // New travel since the previous growth belongs to the reader and is kept.
    // Otherwise restore the position the previous growth actually ended at:
    // an older absolute record could belong to another layout epoch.
    const position = readerMoved ? readerScrollPosition(scroller) : previousScrollTop
    if (position === null) return
    writeScroll(scroller, position, 'reader')
  }

  /**
   * Keep the position a later growth is measured from when the scroller moves
   * with the column's height unchanged: the reader scrolling, or the host
   * pinning the end for a resized composer or window. A scroll that comes with
   * the column's growth is the host's pin for it, which the size subscription
   * measures in the same frame (onResize); recorded here, it would cancel the
   * growth it belongs to. The scroll steps run after the frame's commit wrote
   * the position, so the column's box is read from a laid-out page.
   */
  const onScroll = () => {
    const flow = column
    if (flow === null || !armed) return
    if (Math.abs(flow.getBoundingClientRect().height - boxHeight) > 0.5) return
    notePosition(flow)
  }

  /**
   * The frame task that reads the position after a page change while the
   * reader's message is on its way: the commit that clears a sent draft drops
   * the position in the layout of the frame after it, and no size this slide
   * watches changes there. Read in the frame's read phase, where the layout is
   * taken once for every reader, and held in its write phase, before paint.
   */
  let stopDropWatch: (() => void) | null = null
  const watchDrop = () => {
    if (stopDropWatch !== null || column === null || !submissionEntering()) return
    let watched: HTMLElement | null = null
    stopDropWatch = requestFrame({
      read() {
        const flow = column
        watched = flow !== null && armed && Math.abs(flow.getBoundingClientRect().height - boxHeight) <= 0.5 ? flow : null
      },
      write() {
        stopDropWatch = null
        if (watched !== null && watched === column) notePosition(watched)
      },
    })
  }

  /** Take the position the column's height left unchanged, and hold the column over a drop under a press (holdForEcho). */
  const notePosition = (flow: HTMLElement) => {
    const scroller = flow.closest(CONVERSATION_SCROLL_SELECTOR)
    if (scroller === null) return
    const dropped = lastScrollTop === null ? 0 : lastScrollTop - scroller.scrollTop
    lastScrollTop = scroller.scrollTop
    // A move of the reader's own comes with his intent, which readerAway reports.
    if (dropped > 0.5 && submissionEntering() && !motionReduced() && !readerAway() && !foldBusy()
      && flow.closest(FOLLOWING_TAIL_SELECTOR) !== null) holdForEcho(flow, scroller, dropped)
  }

  /**
   * The column's own box is what grows while text streams, and a resize is the
   * moment the host has just pinned the end: read the growth this frame
   * brought and slide it, or give it back to a reader holding it.
   */
  const onResize = (entries: ResizeObserverEntry[]) => {
    const flow = column
    const phase = flow?.getAttribute(WAIT_ARRIVAL_ATTR)
    const opening = phase === WAIT_STAGE.waiting
    const row = flow && runningRow(flow)
    const handover = hasLocalStatus && !row
    hasLocalStatus = !!row && (phase != null || hasLocalStatus)
    let expanded = 0
    if (row && (opening || openingHeight !== null)) {
      // The last resize can arrive after animationfinish cleared the phase.
      // Only unrelated growth (a reply or late records) needs a glide.
      const style = getComputedStyle(row)
      const seat = parseFloat(style.height) + parseFloat(style.marginTop)
      expanded = seat - (openingHeight ?? 0)
      openingHeight = opening ? seat : null
    } else openingHeight = null
    let grew = 0
    for (const entry of entries) {
      if (flow === null || entry.target !== flow) continue
      const box = blockSize(entry)
      // The first report may be just a loading hint. Keep replacing the
      // baseline through the host's restore and the initial folds (D91, D118).
      boxHeight = flow.getBoundingClientRect().height
      if (!armed || flow.hasAttribute(HISTORY_MOUNT)) {
        armed = true
        height = box
        const scroller = flow.closest(CONVERSATION_SCROLL_SELECTOR)
        lastScrollTop = scroller?.scrollTop ?? 0
        lastReaderRevision = scroller === null ? 0 : readerScrollRevision(scroller)
        continue
      }
      const delta = box - height - expanded
      height = box
      // At fractional zoom a line settling can change the reported height by
      // a fraction of a pixel with the same tail pin. Keep the current glide
      // and its pace through that noise, as in onScroll (D118).
      if (Math.abs(delta) <= 0.5) continue
      grew = delta
      // Any growth is slid, a burst included: startSlide's clamp bounds what a
      // glide carries, and a column the host replaced is no longer the one
      // watched here (sync re-subscribes when it changes).
      if (delta > 0) {
        // A faster arrival bounds this slide at once; smoothing a shorter gap
        // would carry the old pause into the new stream and let offsets build
        // up. Slower arrivals still ease toward their own pace (D118).
        const now = performance.now()
        if (grewAt > 0) {
          const gap = now - grewAt
          arrival = nextStreamArrival(arrival, gap)
        }
        grewAt = now
      }
    }
    const scroller = flow?.closest(CONVERSATION_SCROLL_SELECTOR) ?? null
    const scrollTop = scroller?.scrollTop ?? null
    const previousScrollTop = lastScrollTop
    const revision = scroller === null ? 0 : readerScrollRevision(scroller)
    const readerMoved = revision !== lastReaderRevision
    // Sibling rows can change the pin by less or more than the column grew.
    // Compensate the host's actual position write, not only the column's delta.
    const moved = lastScrollTop === null || scrollTop === null ? 0 : scrollTop - lastScrollTop - expanded
    lastScrollTop = scrollTop
    lastReaderRevision = revision
    holdCheck()
    if (flow === null) return
    const settle = contextStop.measure(row ?? undefined)
    if (flow.hasAttribute(HISTORY_MOUNT) || (grew === 0 && !settle)) return
    if (handover && moved < 0 && slideWanted(flow, true)) {
      startSlide(flow, scroller, moved, true)
      return
    }
    // A quick reply can remove its status while the column is still moving.
    // Spend the pin's actual retreat from that same path, retaining its deadline.
    if (grew < 0 && !settle) {
      if (glide?.slope === undefined || !slideWanted(flow, true)) return stopSlide()
      if (moved < 0) {
        if (carried().distance <= -moved) return stopSlide()
        startSlide(flow, scroller, moved, true)
      }
      return
    }
    if (readerAway()) {
      holdGrowth(flow, previousScrollTop, readerMoved)
      if (scroller !== null) {
        lastScrollTop = scroller.scrollTop
        lastReaderRevision = readerScrollRevision(scroller)
      }
      return
    }
    const transition = handover || opening || phase === WAIT_STAGE.late || settle !== null
    if (!slideWanted(flow, transition || (hasLocalStatus && awaitingFirstPiece))) return
    if (transition) {
      if (settle || handover) awaitingFirstPiece = false
      if (moved > 0) startSlide(flow, scroller, moved, true)
      // The retained rows already travel with the column. Their movement
      // relative to it starts at rest, even on a stop in mid-flight.
      settle?.({ duration: motionMs('--dsh-claude-duration-slide'), easing: motionEase('--dsh-claude-ease-arrival') })
      return
    }
    // A sent draft can shrink the composer by more than its echo adds in the
    // same commit (a long message the transcript folds): the position drops,
    // and the column is held over it for the rows that follow to carry.
    if (moved < 0 && scroller !== null && submissionEntering()) holdForEcho(flow, scroller, -moved)
    else if (moved < 0) stopSlide()
    if (moved <= 0) return
    // A quick second piece must not shorten the first row's glide to the gap
    // between packets. Steering can mount during an earlier stream as well.
    const entering = submissionEntering()
    const beforeStream = (entering || awaitingFirstPiece) && !streaming(STREAMING_SELECTOR)
    const enteringPiece = beforeStream || awaitingFirstPiece || (entering && submissionArrivedWithin(ARRIVAL_COMMIT_MS))
    awaitingFirstPiece = beforeStream
    // Finish the local send's entrance before handing dense output to the host (D118).
    if (arrival.dense && !enteringPiece && glide?.slope === undefined) return stopSlide()
    startSlide(flow, scroller, moved, enteringPiece)
  }

  const stopSession = observeSession(id => {
    releaseColumn()
    if (id !== null) sync()
  })
  return {
    sync,
    endTurn() {
      // The terminal commit may already have removed both the status and
      // the phase mark. An arrival still owns its unspent distance.
      if (glide?.slope === undefined && !contextStop.retained()) stopSlide()
    },
    stop() {
      stopSlide()
      contextStop.cancel()
    },
    isMoving() {
      // The frame can precede the host pin. A changed box still has its
      // ResizeObserver delivery ahead of it, even with no animation yet.
      if (column === null || !column.isConnected || motionReduced()) return false
      if (glide?.column.playState === 'running') {
        // Continuous output can keep replacing the stream slide. Only the
        // entrance and the remainder that its replacement carries gate status.
        return glide.arrival || glide.holdMs > 0 || glide.arrivalEnds > Number(document.timeline.currentTime)
      }
      return armed && Math.abs(column.getBoundingClientRect().height - boxHeight) > 0.5
    },
    holdCheck,
    watchDrop,
    release() {
      stopSession()
      releaseColumn()
      runningRows.release()
      openThinkRows.release()
      runningMarks.release()
    },
  }
}
