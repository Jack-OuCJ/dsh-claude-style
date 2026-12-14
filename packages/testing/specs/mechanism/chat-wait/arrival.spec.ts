/**
 * @capability chat-wait
 * @features chat-wait, chat-follow
 * @risk Hidden rows reserve space, a late context list replays the wait or a stop resurrects the status.
 */
import { expect, test } from 'vitest'
import { WAIT_SHEET, waitArrival } from '@dsh-claude-style/client/mechanisms'
import { CHAT_FLOW_SELECTOR, CHAT_RUNNING_SELECTOR, COMPOSER_INPUT_SELECTOR, CONTEXT_ROW_KIND, CONVERSATION_SESSION_ATTRIBUTE, FLOW_KIND_ATTRIBUTE, PHASE_ATTRIBUTE, PROCESS_CONTENT_SELECTOR, PROCESS_EXPANDED_MODE_ATTRIBUTE, PROCESS_GROUP_SELECTOR, SUBMISSION_ECHO_SELECTOR, TURN_PROCESS_ROW_KIND, TURN_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'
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
  const flow = attach(session, CHAT_FLOW_SELECTOR)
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
  const inject = () => {
    const group = hostElement(PROCESS_GROUP_SELECTOR)
    group.setAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE, '')
    const content = attach(group, PROCESS_CONTENT_SELECTOR)
    for (let i = 0; i < 3; i++) attach(content, `[${FLOW_KIND_ATTRIBUTE}]`, CONTEXT_ROW_KIND).textContent = 'Context'
    status.before(group)
    return group
  }
  return { session, flow, message, heading, status, inject, land() { moving = false } }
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

test('records enter once after the bubble and before the first status pixel takes space', async () => {
  const { flow, message, status, inject, land } = pendingSend()
  const group = inject()
  await expect.poll(() => flow.offsetHeight).toBe(message.offsetHeight)
  land()
  const opening = await entrance(group)
  expect(status.offsetHeight).toBe(0)
  expect(group.offsetHeight).toBeGreaterThan(0)
  await opening.finished
  await entrance(status)
  expect(status.offsetHeight).toBeGreaterThan(0)
})

test('late records enter above a visible status without replaying it', async () => {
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
  expect(records.offsetHeight).toBe(0)
  await entrance(records)
  expect(entering(replacement)).toBeUndefined()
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

test('a stop during flight keeps the final titles and records behind the landing', async () => {
  const { flow, message, heading, status, inject, land } = pendingSend()
  const group = inject()
  await expect.poll(() => group.offsetHeight).toBe(0)
  group.removeAttribute(PROCESS_EXPANDED_MODE_ATTRIBUTE)
  heading.textContent = 'Stopped'
  status.replaceWith(hostElement(TURN_TAIL_SELECTOR))
  await expect.poll(() => flow.offsetHeight).toBe(message.offsetHeight)
  land()
  await expect.poll(() => heading.offsetHeight).toBeGreaterThan(0)
  expect(group.offsetHeight).toBeGreaterThan(0)
  expect(entering(status)).toBeUndefined()
})
