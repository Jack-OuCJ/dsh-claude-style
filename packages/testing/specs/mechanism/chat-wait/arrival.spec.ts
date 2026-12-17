/**
 * @capability chat-wait
 * @features chat-wait, chat-follow, engine
 * @risk The column stalls between arrivals, late records replay the wait or a stop resurrects the status.
 */
import { expect, test } from 'vitest'
import { WAIT_SHEET, waitArrival } from '@dsh-claude-style/client/mechanisms'
import { CHAT_FLOW_SELECTOR, CHAT_RUNNING_SELECTOR, COMPOSER_INPUT_SELECTOR, CONTEXT_ROW_KIND, CONVERSATION_SCROLL_SELECTOR, CONVERSATION_SESSION_ATTRIBUTE, FLOW_KIND_ATTRIBUTE, FOLLOWING_TAIL_ATTRIBUTE, PHASE_ATTRIBUTE, PROCESS_CONTENT_SELECTOR, PROCESS_EXPANDED_MODE_ATTRIBUTE, PROCESS_GROUP_SELECTOR, SUBMISSION_ECHO_SELECTOR, TURN_PROCESS_ROW_KIND, TURN_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { holdReader, releaseReader } from '@dsh-claude-style/engine/scroll-owner'
import { frames } from '../../fixtures/frames'
import { attach, hostElement } from '../../fixtures/host-markup'
import { pageCleanups } from '../../fixtures/page'
import { createSlotHost } from '../../fixtures/slot-host'
import { surfaceAttribute } from '../../fixtures/surface'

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
  return { session, scroller, flow, message, heading, status, inject, land() { moving = false } }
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

test('the echo reserves the live row through handover and the fade leaves the column still', async () => {
  const { flow, message, status, land } = pendingSend()
  status.remove()
  await frames(2)
  const reserved = flow.offsetHeight
  expect(reserved).toBeGreaterThan(message.offsetHeight)
  flow.append(status)
  await frames(2)
  expect(flow.offsetHeight).toBe(reserved)
  expect(getComputedStyle(status).opacity).toBe('0')
  land()
  await (await entrance(status)).finished
  expect(flow.offsetHeight).toBe(reserved)
  expect(getComputedStyle(status).opacity).toBe('1')
})

test('records join the moving bubble but the reserved status waits for the landing', async () => {
  const { flow, status, inject, land } = pendingSend()
  const group = inject()
  const opening = await entrance(group)
  expect(group.offsetHeight).toBeGreaterThan(0)
  opening.pause()
  const content = group.querySelector(PROCESS_CONTENT_SELECTOR)!
  content.append(content.firstElementChild!.cloneNode(true))
  opening.currentTime = Number(opening.effect!.getComputedTiming().duration) * 0.75
  await frames(2)
  expect(status.offsetHeight).toBeGreaterThan(0)
  expect(entering(status)).toBeUndefined()
  expect(group.getAnimations()).toContain(opening)
  const height = flow.offsetHeight
  opening.finish()
  await frames(2)
  expect(getComputedStyle(status).opacity).toBe('0')
  land()
  await (await entrance(status)).finished
  expect(flow.offsetHeight).toBe(height)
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
