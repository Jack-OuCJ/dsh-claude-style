/**
 * @capability process-fold
 * @features chat-fold
 * @risk Opening a stopped turn after the host restores the tail shifts the visible reply by the body height and its gap.
 */
import { beforeEach, expect, test } from 'vitest'
import { CHAT_FOLD_ATTR, createProcessFold, FOLD_SHEET } from '@dsh-claude-style/client/mechanisms'
import { ASSISTANT_STEP_KIND, CHAT_FLOW_SELECTOR, CHAT_TURN_ATTRIBUTE, FLOW_KIND_ATTRIBUTE, PROCESS_ACTIVITY_SELECTOR, PROCESS_BODY_SELECTOR, PROCESS_GROUP_SELECTOR, TURN_ERROR_SELECTOR, TURN_TAIL_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { attach, hostElement } from '../../fixtures/host-markup'
import { surfaceAttribute } from '../../fixtures/surface'
import { cleanupWith, frames } from '../../fixtures/teardown'

beforeEach(() => {
  const root = surfaceAttribute('skin.root')
  document.body.setAttribute(root, '')
  document.body.setAttribute(CHAT_FOLD_ATTR, '')
  const style = document.createElement('style')
  style.textContent = FOLD_SHEET
  document.head.append(style)
  cleanupWith(createProcessFold())
  cleanupWith(() => {
    style.remove()
    document.body.removeAttribute(root)
    document.body.removeAttribute(CHAT_FOLD_ATTR)
  })
})

function processGroup(flow: HTMLElement) {
  const group = attach(flow, PROCESS_GROUP_SELECTOR)
  group.setAttribute(CHAT_TURN_ATTRIBUTE, 'turn')
  const header = attach(group, PROCESS_ACTIVITY_SELECTOR)
  const body = attach(group, PROCESS_BODY_SELECTOR)
  body.setAttribute('hidden', 'until-found')
  body.textContent = 'Tool call'
  header.onclick = () => {
    if (body.hasAttribute('hidden')) body.removeAttribute('hidden')
    else body.setAttribute('hidden', 'until-found')
  }
  return { body, header }
}

test('the first layout includes only the stopped turn’s final disclosure and respects a later manual collapse', async () => {
  const flow = hostElement(CHAT_FLOW_SELECTOR)
  const earlier = processGroup(flow)
  const final = processGroup(flow)
  flow.append(hostElement(TURN_ERROR_SELECTOR), hostElement(TURN_TAIL_SELECTOR))
  document.body.append(flow)
  const initial = flow.offsetHeight
  const duringPress: number[] = []
  final.header.addEventListener('click', () => duringPress.push(flow.offsetHeight), { capture: true, once: true })
  expect(earlier.body.offsetHeight).toBe(0)
  expect(final.body.offsetHeight).toBeGreaterThan(0)
  await frames(2)
  expect(duringPress).toEqual([initial])
  expect(final.body.hasAttribute('hidden')).toBe(false)
  expect(flow.offsetHeight).toBe(initial)
  final.header.click()
  await frames(2)
  expect(final.body.offsetHeight).toBe(0)
})

test('a process already open on arrival can be collapsed on the first click', async () => {
  const flow = hostElement(CHAT_FLOW_SELECTOR)
  const { header, body } = processGroup(flow)
  body.removeAttribute('hidden')
  flow.append(hostElement(TURN_ERROR_SELECTOR), hostElement(TURN_TAIL_SELECTOR))
  document.body.append(flow)
  await frames(2)
  header.click()
  await frames(2)
  expect(body.offsetHeight).toBe(0)
})

test('a final answer keeps the preceding group collapsed from the first layout', async () => {
  const flow = hostElement(CHAT_FLOW_SELECTOR)
  const { body } = processGroup(flow)
  const answer = document.createElement('div')
  answer.setAttribute(FLOW_KIND_ATTRIBUTE, ASSISTANT_STEP_KIND)
  answer.setAttribute(CHAT_TURN_ATTRIBUTE, 'turn')
  flow.append(answer, hostElement(TURN_TAIL_SELECTOR))
  document.body.append(flow)
  expect(body.offsetHeight).toBe(0)
  await frames(2)
  expect(body.offsetHeight).toBe(0)
})
