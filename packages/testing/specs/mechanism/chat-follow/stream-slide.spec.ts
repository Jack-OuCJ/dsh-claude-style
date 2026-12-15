/**
 * The stream slide carries the tail growth of the reader's own message and measures each slide from the position last painted.
 * @capability chat-follow
 * @features chat-follow, engine
 * @risk The reader's own message jumps the transcript once per commit, or a pin made for the composer or by the reader's scroll is slid a second time and pushes the transcript down before it glides up.
 */
import { expect, test } from 'vitest'
import { createStreamSlide } from '@dsh-claude-style/client/mechanisms'
import { ASSISTANT_STEP_KIND, CHAT_FLOW_SELECTOR, CHAT_RUNNING_SELECTOR, CONTEXT_ROW_KIND, CONVERSATION_SCROLL_SELECTOR, CONVERSATION_SESSION_ATTRIBUTE, PHASE_ATTRIBUTE, FLOW_KIND_ATTRIBUTE, FOLLOWING_TAIL_SELECTOR, PROCESS_ACTIVITY_SELECTOR, PROCESS_BODY_SELECTOR, PROCESS_CONTENT_SELECTOR, PROCESS_EXPANDED_MODE_ATTRIBUTE, PROCESS_GROUP_SELECTOR, SHIMMER_SELECTOR, STREAMING_SELECTOR, TURN_PROCESS_ROW_KIND, TURN_TAIL_SELECTOR, TOOL_CALL_KIND } from '@dsh-claude-style/contracts/dom'
import { frames } from '../../fixtures/frames'
import { hostAttribute, hostElement } from '../../fixtures/host-markup'
import { pageCleanups } from '../../fixtures/page'
import { motionTokens } from '../../fixtures/theme-tokens'

/** The slide token's duration, which an arrival glides over. */
const SLIDE_MS = Number.parseFloat(motionTokens().find(entry => entry.token.endsWith('-duration-slide'))!.value)

const cleanups = pageCleanups()

/**
 * A scroller pinned to its end, a following root, the flow column and a composer seat below it. A
 * running turn carries the host's status line with its shimmer, which stands from the moment a
 * message is sent.
 */
function conversation(options: { entering: () => boolean, running?: boolean }) {
  const scroller = hostElement(CONVERSATION_SCROLL_SELECTOR)
  scroller.style.cssText = 'height:300px;overflow:auto'
  const root = hostElement(FOLLOWING_TAIL_SELECTOR)
  const column = hostElement(CHAT_FLOW_SELECTOR)
  const history = document.createElement('div')
  history.style.height = '1200px'
  column.append(history)
  if (options.running === true) {
    const status = hostElement(CHAT_RUNNING_SELECTOR)
    status.append(hostElement(SHIMMER_SELECTOR))
    history.append(status)
  }
  const composer = document.createElement('div')
  composer.style.height = '60px'
  root.append(column)
  scroller.append(root, composer)
  document.body.append(scroller)
  const slide = createStreamSlide({ foldBusy: () => false, submissionEntering: options.entering, readerAway: () => false, slideStarted: () => {} })
  cleanups.push(() => slide.release())
  slide.sync()
  /** The host's follow: the end written outright, as ChatViewport writes it in the commit. */
  const pin = () => { scroller.scrollTop = scroller.scrollHeight }
  /** A row the host commits at the tail and pins to. */
  const commit = (height: number, streaming = false) => {
    const row = document.createElement('div')
    row.style.height = `${height}px`
    if (streaming) row.setAttribute(hostAttribute(STREAMING_SELECTOR), '')
    column.append(row)
    pin()
    return row
  }
  return { scroller, column, composer, pin, commit, slide }
}

/** The running slide's starting offset and duration, or null while none runs. */
function slideOf(column: HTMLElement) {
  const animation = column.getAnimations()[0]
  if (animation === undefined) return null
  const effect = animation.effect as KeyframeEffect
  const from = /translateY\((-?[\d.]+)px\)/.exec(String(effect.getKeyframes()[0]?.transform))
  return { from: from === null ? Number.NaN : Number(from[1]), duration: Number(effect.getTiming().duration) }
}

test('the reader\'s own message arriving slides its growth before any text streams, over the whole slide', async () => {
  const page = conversation({ entering: () => true, running: true })
  page.pin()
  await frames(3)
  // The echo, then a frame later the row that replaces it with the turn's first rows.
  page.commit(120)
  await frames(1)
  expect(slideOf(page.column)).toEqual({ from: 120, duration: SLIDE_MS })
  page.commit(130)
  await frames(1)
  expect(slideOf(page.column)?.duration).toBe(SLIDE_MS)
  expect(slideOf(page.column)?.from).toBeGreaterThan(130)
})

async function pauseArrival(column: HTMLElement) {
  await expect.poll(() => column.getAnimations().length).toBe(1)
  const first = column.getAnimations()[0]!
  first.pause()
  return first
}

test('a second arrival keeps the screen position and speed of the moving history', async () => {
  const page = conversation({ entering: () => true })
  page.pin()
  await frames(2)
  const history = page.column.firstElementChild!
  const y = (animation: Animation, ms: number) => {
    animation.currentTime = ms
    return history.getBoundingClientRect().top
  }
  page.commit(120)
  const first = await pauseArrival(page.column)
  const before = y(first, SLIDE_MS / 2 - 1)
  const join = y(first, SLIDE_MS / 2)
  page.commit(100)
  await expect.poll(() => first.playState).toBe('idle')
  const next = page.column.getAnimations()[0]!
  next.pause()
  const start = y(next, 0)
  expect(start).toBeCloseTo(join, 2)
  expect(start - y(next, 1)).toBeCloseTo(before - join, 1)
  expect(y(next, SLIDE_MS - 1) - y(next, SLIDE_MS)).toBeCloseTo(0, 1)
})

test('a fast reply removing the live row spends only its own height from the arrival', async () => {
  const page = conversation({ entering: () => true })
  page.pin()
  await frames(2)
  const history = page.column.firstElementChild!
  // Keep the translating column out of the scroll extent, as in the host.
  page.column.parentElement!.style.overflow = 'clip'
  const row = page.commit(140)
  const first = await pauseArrival(page.column)
  first.currentTime = SLIDE_MS / 3
  const before = history.getBoundingClientRect().top
  page.slide.endTurn()
  row.style.height = '120px'
  page.pin()
  await expect.poll(() => first.playState).toBe('idle')
  const last = page.column.getAnimations()[0]!
  expect(last).toBeDefined()
  last.currentTime = 0
  expect(history.getBoundingClientRect().top).toBeCloseTo(before, 2)
  expect(Number(last.effect!.getTiming().duration)).toBeLessThan(SLIDE_MS)
})

test('the selected session takes the slide while the previous column stays connected', async () => {
  const page = conversation({ entering: () => false })
  const owner = document.createElement('section')
  owner.setAttribute(PHASE_ATTRIBUTE, 'active')
  owner.append(page.scroller)
  page.scroller.setAttribute(CONVERSATION_SESSION_ATTRIBUTE, 'one')
  document.body.append(owner)
  page.pin()
  await frames(2)
  page.commit(60, true)
  await frames(1)
  expect(slideOf(page.column)).not.toBeNull()
  const next = owner.cloneNode(true) as HTMLElement
  const scroller = next.querySelector<HTMLElement>(CONVERSATION_SCROLL_SELECTOR)!
  scroller.setAttribute(CONVERSATION_SESSION_ATTRIBUTE, 'two')
  const column = scroller.querySelector<HTMLElement>(CHAT_FLOW_SELECTOR)!
  owner.setAttribute(PHASE_ATTRIBUTE, 'hero')
  document.body.append(next)
  scroller.scrollTop = scroller.scrollHeight
  await frames(2)
  expect(slideOf(page.column)).toBeNull()
  expect(slideOf(column)).toBeNull()
  page.slide.sync()
  const before = scroller.scrollTop
  column.append(page.commit(60, true).cloneNode(true))
  scroller.scrollTop = scroller.scrollHeight
  await frames(1)
  expect(slideOf(page.column)).toBeNull()
  expect(scroller.scrollTop).toBeGreaterThan(before)
  expect(slideOf(column)?.from).toBe(scroller.scrollTop - before)
})

test('an equal-height status replacement joins the current arrival and its cancellation', async () => {
  const page = conversation({ entering: () => true })
  page.pin()
  await frames(3)
  const seat = page.commit(44)
  expect(page.slide.isMoving()).toBe(true)
  await frames(1)
  const arrival = page.column.getAnimations()[0]!
  await arrival.ready
  const status = hostElement(CHAT_RUNNING_SELECTOR)
  status.style.height = seat.style.height
  seat.replaceWith(status)
  await frames(1)
  expect(page.column.getAnimations()[0]).toBe(arrival)
  expect(status.getAnimations()[0]?.startTime).toBe(arrival.startTime)
  arrival.cancel()
  expect(page.slide.isMoving()).toBe(false)
  await frames(2)
  expect(status.getAnimations()).toHaveLength(0)
})

// DSH retains the same records, adds both headings and removes the waiting
// row. The pin only moves by the net growth, unlike the records themselves.
async function stopWithRecords(entering: boolean, options: { finalKind?: string, following?: boolean, empty?: boolean } = {}) {
  const { following = true, finalKind } = options
  const page = conversation({ entering: () => entering })
  const heading = document.createElement('div')
  heading.setAttribute(FLOW_KIND_ATTRIBUTE, TURN_PROCESS_ROW_KIND)
  const group = hostElement(PROCESS_GROUP_SELECTOR)
  group.setAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE, '')
  const summary = hostElement(PROCESS_ACTIVITY_SELECTOR)
  summary.hidden = true
  const body = hostElement(PROCESS_BODY_SELECTOR)
  const content = hostElement(PROCESS_CONTENT_SELECTOR)
  for (let i = 0; i < 4; i++) {
    const row = document.createElement('div')
    row.setAttribute(FLOW_KIND_ATTRIBUTE, CONTEXT_ROW_KIND)
    row.style.height = '28px'
    content.append(row)
  }
  body.append(content)
  group.append(summary, body)
  const status = hostElement(CHAT_RUNNING_SELECTOR)
  status.style.height = '40px'
  page.column.append(heading, group, status)
  if (options.empty) group.remove()
  if (following) page.pin()
  else page.column.parentElement!.removeAttribute(hostAttribute(FOLLOWING_TAIL_SELECTOR))
  await frames(3)
  const waitHeight = status.offsetHeight
  heading.style.height = '48px'
  summary.style.cssText = 'display:block;height:18px'
  summary.hidden = false
  group.removeAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE)
  if (finalKind) {
    const last = document.createElement('div')
    last.setAttribute(FLOW_KIND_ATTRIBUTE, finalKind)
    if (finalKind === TOOL_CALL_KIND) content.append(last)
    else group.after(last)
  }
  status.replaceWith(hostElement(TURN_TAIL_SELECTOR))
  if (following) page.pin()
  await frames(1)
  return { ...page, body, heading, summary, waitHeight }
}

for (const entering of [true, false]) {
  test(`a context-only stop glides the pin and retained rows together (entering=${entering})`, async () => {
    const { column, body, heading, summary, slide } = await stopWithRecords(entering)
    expect(slideOf(column)).toEqual({ from: 26, duration: SLIDE_MS })
    expect(slideOf(body)).toEqual({ from: -66, duration: SLIDE_MS })
    const animations = [column, body, heading, summary].map(node => node.getAnimations()[0]!)
    await Promise.all(animations.map(animation => animation.ready))
    expect(new Set(animations.map(animation => animation.startTime)).size).toBe(1)
    slide.stop()
    expect(column.getAnimations({ subtree: true })).toHaveLength(0)
  })
}

test('the stop heading replaces a settled wait smoothly even without records', async () => {
  const { column, heading, waitHeight } = await stopWithRecords(false, { empty: true })
  expect(slideOf(column)).toEqual({ from: heading.offsetHeight - waitHeight, duration: SLIDE_MS })
  expect(heading.getAnimations()).toHaveLength(1)
})

for (const finalKind of [TOOL_CALL_KIND, ASSISTANT_STEP_KIND]) {
  test(`a final ${finalKind} arriving with the tail keeps its own motion`, async () => {
    const { column } = await stopWithRecords(false, { finalKind })
    expect(column.getAnimations({ subtree: true })).toHaveLength(0)
  })
}

test('a stop does not move an unfollowed transcript', async () => {
  const { column } = await stopWithRecords(false, { following: false })
  expect(column.getAnimations({ subtree: true })).toHaveLength(0)
})

test('fractional reflow leaving the pin unchanged preserves the arrival and its clock', async () => {
  const page = conversation({ entering: () => true })
  page.pin()
  await frames(3)
  const row = page.commit(120)
  await frames(1)
  const arrival = page.column.getAnimations()[0]
  expect(arrival).toBeDefined()
  const pin = page.scroller.scrollTop
  // A line's fractional size settles while the host is swapping the echo.
  row.style.height = '119.875px'
  await frames(1)
  expect(page.scroller.scrollTop).toBe(pin)
  expect(page.column.getAnimations()[0]).toBe(arrival)
  row.style.height = '120px'
  await frames(1)
  expect(page.column.getAnimations()[0]).toBe(arrival)
})

test('growth with neither a stream nor the reader\'s own message arriving is not slid', async () => {
  const page = conversation({ entering: () => false })
  page.pin()
  await frames(3)
  page.commit(120)
  await frames(2)
  expect(slideOf(page.column)).toBeNull()
})

test('a pin the host made for a taller composer is not slid again with the next growth', async () => {
  const page = conversation({ entering: () => true })
  page.pin()
  await frames(3)
  // A draft growing lines: the seat grows and the host pins the end, the column unchanged.
  page.composer.style.height = '220px'
  page.pin()
  await frames(3)
  // The send clears the draft and the echo arrives in the same commit.
  page.composer.style.height = '60px'
  page.commit(230)
  await frames(1)
  // The reader sees the column move by what the end moved in this frame alone.
  expect(slideOf(page.column)?.from).toBe(70)
})

test('the reader\'s own travel away from the end is part of the arrival\'s glide', async () => {
  let entering = false
  const page = conversation({ entering: () => entering })
  page.pin()
  await frames(3)
  page.scroller.scrollTop -= 500
  await frames(3)
  entering = true
  page.commit(120)
  await frames(1)
  expect(slideOf(page.column)?.from).toBe(620)
})

test('streamed pieces landing during an arrival\'s glide keep the time that glide has left', async () => {
  let entering = true
  const page = conversation({ entering: () => entering, running: true })
  page.pin()
  await frames(3)
  page.commit(120)
  await frames(1)
  const arrival = page.column.getAnimations()[0]!
  await arrival.ready
  // A restart cancels the arrival's animation, which then reads no start time.
  const arrivalEnds = Number(arrival.startTime) + SLIDE_MS
  entering = false
  // Two pieces a frame apart set the pace to that frame.
  page.commit(20, true)
  await frames(1)
  page.commit(20, true)
  await frames(1)
  const piece = slideOf(page.column)!
  const left = arrivalEnds - Number(document.timeline.currentTime)
  expect(left).toBeGreaterThan(100)
  expect(piece.duration).toBeGreaterThanOrEqual(left - 20)
  expect(piece.duration).toBeLessThanOrEqual(SLIDE_MS)
})

test('the first streaming row after a settled echo keeps its glide through the next piece', async () => {
  let entering = true
  const page = conversation({ entering: () => entering, running: true })
  page.pin()
  await frames(3)
  page.commit(120)
  await frames(1)
  await page.column.getAnimations()[0]!.finished
  entering = false
  page.commit(48, true)
  await frames(2)
  const first = page.column.getAnimations()[0]!
  await first.ready
  const end = Number(first.startTime) + SLIDE_MS
  page.commit(30, true)
  await frames(1)
  expect(slideOf(page.column)?.duration ?? 0).toBeGreaterThanOrEqual(end - Number(document.timeline.currentTime))
})

for (const shrink of [
  // The host changes the composer at the press: the end drops before the echo commits.
  { name: 'under the press before the echo', from: 220, echo: 0 },
  // A long draft sent: its echo stands folded, shorter than the composer it leaves, in the same commit.
  { name: 'by more than the echo adds in the same commit', from: 420, echo: 200 },
]) {
  test(`a composer shrinking ${shrink.name} holds the column until the rows that follow carry it`, async () => {
    const page = conversation({ entering: () => true })
    page.composer.style.height = `${shrink.from}px`
    page.pin()
    await frames(3)
    page.composer.style.height = '60px'
    if (shrink.echo > 0) page.commit(shrink.echo)
    await frames(2)
    const held = slideOf(page.column)!
    expect(held.from).toBe(-160)
    expect(held.duration).toBeGreaterThan(SLIDE_MS)
    page.commit(230)
    await frames(1)
    expect(slideOf(page.column)).toEqual({ from: 70, duration: SLIDE_MS })
  })
}

test('a composer shrinking with no message on its way lets the column follow the end', async () => {
  const page = conversation({ entering: () => false })
  page.composer.style.height = '220px'
  page.pin()
  await frames(3)
  page.composer.style.height = '60px'
  await frames(2)
  expect(slideOf(page.column)).toBeNull()
})
