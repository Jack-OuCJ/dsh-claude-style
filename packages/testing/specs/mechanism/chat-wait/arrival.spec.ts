/**
 * @capability chat-wait
 * @features chat-wait, chat-follow, engine
 * @risk The column stalls between arrivals, late records replay the wait or a stop resurrects the status.
 */
import { expect, test } from 'vitest'
import { createStreamSlide, WAIT_SHEET, waitArrival } from '@dsh-claude-style/client/mechanisms'
import { ASSISTANT_STEP_KIND, CHAT_FLOW_SELECTOR, CHAT_RUNNING_HOLDING_ATTRIBUTE, CHAT_RUNNING_SELECTOR, CHAT_TURN_ATTRIBUTE, COMPOSER_INPUT_SELECTOR, CONTEXT_ROW_KIND, CONVERSATION_SCROLL_SELECTOR, CONVERSATION_SESSION_ATTRIBUTE, FLOW_KIND_ATTRIBUTE, FOLLOWING_TAIL_ATTRIBUTE, PHASE_ATTRIBUTE, PROCESS_CONTENT_SELECTOR, PROCESS_EXPANDED_MODE_ATTRIBUTE, PROCESS_GROUP_SELECTOR, SUBMISSION_ECHO_SELECTOR, TURN_PROCESS_ROW_KIND, TURN_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { holdReader, releaseReader } from '@dsh-claude-style/engine/scroll-owner'
import { frames } from '../../fixtures/frames'
import { attach, hostElement } from '../../fixtures/host-markup'
import { pageCleanups } from '../../fixtures/page'
import { createSlotHost } from '../../fixtures/slot-host'
import { surfaceAttribute } from '../../fixtures/surface'
import { motionTokens } from '../../fixtures/theme-tokens'

const cleanups = pageCleanups()
function pendingSend() {
  const root = surfaceAttribute('skin.root')
  document.body.setAttribute(root, '')
  cleanups.push(() => document.body.removeAttribute(root))
  const sheet = document.createElement('style')
  sheet.textContent = WAIT_SHEET
  document.body.append(sheet)
  const phase = attach(document.body, `[${PHASE_ATTRIBUTE}]`, 'active')
  const session = attach(phase, `[${CONVERSATION_SESSION_ATTRIBUTE}]`, 'a')
  const scroller = attach(session, CONVERSATION_SCROLL_SELECTOR)
  scroller.setAttribute(FOLLOWING_TAIL_ATTRIBUTE, '')
  const flow = attach(scroller, CHAT_FLOW_SELECTOR)
  flow.style.display = 'flex'
  flow.style.flexDirection = 'column'
  const composer = attach(document.body, COMPOSER_INPUT_SELECTOR)
  composer.textContent = 'Hello'
  let moving = true
  const view = waitArrival(createSlotHost('a').ctx, () => moving, () => {})
  cleanups.push(view.stop)
  composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  const message = attach(flow, SUBMISSION_ECHO_SELECTOR)
  message.style.height = '70px'
  const heading = attach(flow, `[${FLOW_KIND_ATTRIBUTE}]`, TURN_PROCESS_ROW_KIND)
  const status = attach(flow, CHAT_RUNNING_SELECTOR)
  status.textContent = 'Thinking'
  status.style.marginTop = '12px'
  // RunningStatus has a 28px line with 4px above it, plus the adjacent row gap.
  status.style.height = '32px'
  const inject = () => {
    const group = hostElement(PROCESS_GROUP_SELECTOR)
    group.setAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE, '')
    const content = attach(group, PROCESS_CONTENT_SELECTOR)
    for (let i = 0; i < 3; i++) attach(content, `[${FLOW_KIND_ATTRIBUTE}]`, CONTEXT_ROW_KIND).textContent = 'Context'
    status.before(group)
    return group
  }
  return { session, scroller, flow, message, heading, status, inject, view, land() { moving = false } }
}

const entering = (node: Element) => node.getAnimations().find(a => a.playState === 'running')

async function entrance(node: Element) {
  const end = performance.now() + 2000
  while (performance.now() < end) {
    const animation = entering(node)
    if (animation) return animation
    await frames(1)
  }
  throw new Error('No entrance observed for ' + node.textContent)
}

async function halfway(status: Element) {
  const opening = await entrance(status)
  opening.pause()
  opening.currentTime = Number(opening.effect!.getTiming().duration) / 2
  return opening
}

async function traceStatus(status: HTMLElement, duration: number) {
  const start = performance.now()
  const samples = []
  do {
    await frames(1)
    samples.push({ height: status.offsetHeight, visible: Number(getComputedStyle(status).opacity) > 0, moving: !!entering(status) })
  } while (performance.now() - start < duration)
  return samples
}

test('the echo and pending status cost no space until a stable landing frame', async () => {
  const { flow, message, status, land, view } = pendingSend()
  status.remove()
  await frames(2)
  const resting = message.offsetHeight
  expect(flow.offsetHeight).toBe(resting)
  flow.append(status)
  await frames(2)
  expect(flow.offsetHeight).toBe(resting)
  expect(getComputedStyle(status).opacity).toBe('0')
  expect(view.presentation(status)).toBe('hidden')
  land()
  await frames(1)
  expect(entering(status)).toBeUndefined()
  const opening = await halfway(status)
  expect(view.presentation(status)).toBe('opening')
  const middle = flow.offsetHeight
  expect(middle).toBeGreaterThan(resting)
  opening.finish()
  await expect.poll(() => view.presentation(status)).toBe('visible')
  expect(flow.offsetHeight).toBeGreaterThan(middle)
  expect(getComputedStyle(status).opacity).toBe('1')
})

test.each(['partial', 'complete'])('a late intrinsic line hands its %s height to the tail after the submission window', async stage => {
  const { scroller, flow, message, status, heading, land } = pendingSend()
  status.remove()
  heading.remove()
  scroller.style.cssText = 'height:50px;overflow:auto'
  const pin = new ResizeObserver(() => { scroller.scrollTop = scroller.scrollHeight })
  pin.observe(flow)
  const slide = createStreamSlide({ foldBusy: () => false, submissionEntering: () => false, readerAway: () => false, slideStarted() {} })
  slide.sync()
  cleanups.push(() => { pin.disconnect(); slide.release() })
  land()
  await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0)
  const top = () => message.getBoundingClientRect().top
  const resting = top()
  expect(flow.offsetHeight).toBe(message.offsetHeight)
  status.style.height = 'auto'
  status.style.lineHeight = '3em'
  flow.append(status)
  if (stage === 'complete') await (await entrance(status)).finished
  else await halfway(status)
  await expect.poll(() => scroller.scrollTop).toBe(flow.offsetHeight - scroller.clientHeight)
  expect(flow.getAnimations()).toHaveLength(0)
  const position = top()
  expect(position).toBeLessThan(resting)
  const tail = hostElement(TURN_TAIL_SELECTOR)
  tail.style.height = '5em'
  const answer = hostElement(`[${FLOW_KIND_ATTRIBUTE}]`, ASSISTANT_STEP_KIND)
  answer.textContent = 'OK'
  status.replaceWith(answer, tail)
  slide.endTurn()
  const handoff = await entrance(flow)
  handoff.currentTime = 0
  expect(top()).toBeCloseTo(position)
  const positions = [position]
  while (handoff.playState === 'running') {
    await frames(1)
    positions.push(top())
  }
  expect(positions.every((value, index) => !index || value <= positions[index - 1])).toBe(true)
  expect(positions.some(value => value < position && value > top())).toBe(true)
  expect(top()).toBeLessThan(position)
})

test('records join the moving bubble but the status waits for the landing', async () => {
  const { flow, status, inject, land } = pendingSend()
  const group = inject()
  const opening = await entrance(group)
  expect(group.offsetHeight).toBeGreaterThan(0)
  opening.pause()
  const content = group.querySelector(PROCESS_CONTENT_SELECTOR)!
  content.append(content.firstElementChild!.cloneNode(true))
  opening.currentTime = Number(opening.effect!.getComputedTiming().duration) * 0.75
  await frames(2)
  expect(status.offsetHeight).toBe(0)
  expect(entering(status)).toBeUndefined()
  expect(group.getAnimations()).toContain(opening)
  const height = flow.offsetHeight
  opening.finish()
  await frames(2)
  expect(getComputedStyle(status).opacity).toBe('0')
  land()
  await (await entrance(status)).finished
  expect(flow.offsetHeight).toBeGreaterThan(height)
})

test('an answer already painted for this turn precludes a delayed status even before a snapshot', async () => {
  const { message, status, land } = pendingSend()
  message.setAttribute(CHAT_TURN_ATTRIBUTE, '2')
  const answer = hostElement(`[${FLOW_KIND_ATTRIBUTE}]`, ASSISTANT_STEP_KIND)
  answer.setAttribute(CHAT_TURN_ATTRIBUTE, '2')
  answer.textContent = 'OK'
  status.before(answer)
  land()
  const duration = parseFloat(motionTokens().find(token => token.token.endsWith('-duration-enter'))!.value)
  const samples = await traceStatus(status, duration)
  const tail = hostElement(TURN_TAIL_SELECTOR)
  tail.setAttribute(CHAT_TURN_ATTRIBUTE, '2')
  status.replaceWith(tail)
  await expect.poll(() => status.getAnimations()).toHaveLength(0)
  expect(samples.every(sample => !sample.height && !sample.visible && !sample.moving)).toBe(true)
})

test('holding the status during expansion preserves the current height until the tail replaces it', async () => {
  const { status, land } = pendingSend()
  land()
  const opening = await entrance(status)
  opening.currentTime = Number(opening.effect!.getTiming().duration) / 3
  const partial = status.offsetHeight
  status.setAttribute(CHAT_RUNNING_HOLDING_ATTRIBUTE, '')
  const samples = await traceStatus(status, Number(opening.effect!.getTiming().duration))
  expect(samples.every(sample => sample.height === partial && !sample.moving)).toBe(true)
  expect(opening.playState).toBe('paused')
  status.replaceWith(hostElement(TURN_TAIL_SELECTOR))
  await expect.poll(() => opening.playState).toBe('idle')
})

test('without records the status stays visible through late records', async () => {
  const { status, inject, land } = pendingSend()
  land()
  await (await entrance(status)).finished
  const group = inject()
  await entrance(group)
  expect(entering(status)).toBeUndefined()
  expect(getComputedStyle(status).opacity).toBe('1')
})

test('a replacement status inherits the active entrance as late records arrive', async () => {
  const { status, inject, land } = pendingSend()
  land()
  const opening = await entrance(status)
  await opening.ready
  const replacement = hostElement(CHAT_RUNNING_SELECTOR)
  replacement.textContent = status.textContent
  const records = inject()
  status.replaceWith(replacement)
  const inherited = await entrance(replacement)
  expect(inherited.startTime).toBe(opening.startTime)
  inherited.pause()
  inherited.currentTime = Number(inherited.effect!.getTiming().duration) / 2
  await entrance(records)
  expect(records.offsetHeight).toBeGreaterThan(0)
  expect(replacement.getAnimations()).toContain(inherited)
  inherited.finish()
})

test('a session switch releases both pending rows and cancels the landing callback', async () => {
  const { session, status, inject, land } = pendingSend()
  const group = inject()
  await frames(2)
  session.setAttribute(CONVERSATION_SESSION_ATTRIBUTE, 'b')
  await frames(2)
  land()
  await frames(2)
  for (const row of [group, status]) {
    expect(row.offsetHeight).toBeGreaterThan(0)
    expect(entering(row)).toBeUndefined()
  }
})

test('taking over the scroll releases the status and overlapping late records', async () => {
  const { scroller, status, inject, land } = pendingSend()
  land()
  const waiting = await entrance(status)
  waiting.pause()
  const group = inject()
  const records = await entrance(group)
  holdReader(scroller)
  cleanups.push(() => releaseReader(scroller))
  await expect.poll(() => [records.playState, waiting.playState]).toEqual(['idle', 'idle'])
  for (const row of [group, status]) {
    expect(row.offsetHeight).toBeGreaterThan(0)
    expect(getComputedStyle(row).opacity).toBe('1')
  }
})

test('a stop while opening the records cannot start a stale status', async () => {
  const { heading, status, inject, land } = pendingSend()
  const group = inject()
  land()
  const opening = await entrance(group)
  group.removeAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE)
  heading.textContent = 'Stopped'
  status.replaceWith(hostElement(TURN_TAIL_SELECTOR))
  await Promise.allSettled([opening.finished])
  await frames(2)
  expect(group.offsetHeight).toBeGreaterThan(0)
  expect(entering(status)).toBeUndefined()
})

test('an early stop brings the final titles and records into the moving column together', async () => {
  const { flow, heading, status, inject } = pendingSend()
  const group = inject()
  await expect.poll(() => group.offsetHeight).toBe(0)
  const reserved = flow.offsetHeight
  group.removeAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE)
  heading.textContent = 'Stopped'
  status.replaceWith(hostElement(TURN_TAIL_SELECTOR))
  await frames(1)
  expect(flow.offsetHeight).toBe(reserved)
  await expect.poll(() => heading.offsetHeight).toBeGreaterThan(0)
  expect(group.offsetHeight).toBeGreaterThan(0)
  expect(entering(status)).toBeUndefined()
})
