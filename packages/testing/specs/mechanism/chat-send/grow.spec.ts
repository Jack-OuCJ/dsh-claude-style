/**
 * @capability chat-send
 * @features chat-send
 * @risk Replacing a submission echo shrinks a visible bubble and postpones its arrival.
 */
import { expect, test, vi } from 'vitest'
import { adoptPrefs, clearPrefsAttributes, installChatSend, MOTION_SHEET, SEND_SHEET } from '@dsh-claude-style/client/mechanisms'
import { CHAT_FLOW_SELECTOR, CHAT_TURN_ATTRIBUTE, COMPOSER_CARD_SELECTOR, COMPOSER_INPUT_SELECTOR, COMPOSER_TRAILING_SELECTOR, CONVERSATION_SESSION_ATTRIBUTE, DARK_THEME_ATTRIBUTE, FLOW_KIND_ATTRIBUTE, PHASE_ATTRIBUTE, SUBMISSION_ECHO_SELECTOR, USER_ROW_KIND } from '@dsh-claude-style/contracts/dom'
import { clampPrefs } from '@dsh-claude-style/contracts/prefs'
import { CONVERSATION_PARTS } from '@dsh-claude-style/engine/parts-table'
import { frames } from '../../fixtures/frames'
import { attach, hostElement } from '../../fixtures/host-markup'
import { pageCleanups } from '../../fixtures/page'
import { createSlotHost } from '../../fixtures/slot-host'
import { surfaceAttribute } from '../../fixtures/surface'
import { literalThemeSheet } from '../../fixtures/theme-tokens'

const cleanups = pageCleanups()
function conversation() {
  const root = surfaceAttribute('skin.root')
  document.body.setAttribute(root, '')
  const sheet = document.createElement('style')
  sheet.textContent = literalThemeSheet('body', DARK_THEME_ATTRIBUTE) + MOTION_SHEET + SEND_SHEET
  document.body.append(sheet)
  const phase = attach(document.body, `[${PHASE_ATTRIBUTE}]`, 'active')
  const session = attach(phase, `[${CONVERSATION_SESSION_ATTRIBUTE}]`, 'a')
  const flow = attach(session, CHAT_FLOW_SELECTOR)
  const card = attach(document.body, COMPOSER_CARD_SELECTOR)
  const input = attach(card, COMPOSER_INPUT_SELECTOR)
  input.textContent = 'Same words'
  const button = attach(attach(card, COMPOSER_TRAILING_SELECTOR), 'button')
  button.setAttribute(surfaceAttribute('skin.part'), CONVERSATION_PARTS.primary)
  adoptPrefs(clampPrefs({ messageEnter: 'grow', chatSend: true, motion: 'full' }))
  const stop = installChatSend(createSlotHost('a').ctx, {} as Parameters<typeof installChatSend>[1])
  cleanups.push(stop, () => {
    adoptPrefs(clampPrefs({}))
    clearPrefsAttributes()
    document.body.removeAttribute(root)
  })
  const press = (method = 'Enter') => method === 'click' ? button.click()
    : input.dispatchEvent(new KeyboardEvent('keydown', { key: method, bubbles: true }))
  const mount = async (previous?: HTMLElement, turn?: string) => {
    const row = turn ? hostElement(`[${FLOW_KIND_ATTRIBUTE}]`, USER_ROW_KIND) : hostElement(SUBMISSION_ECHO_SELECTOR)
    if (turn) row.setAttribute(CHAT_TURN_ATTRIBUTE, turn)
    row.textContent = input.textContent
    if (previous) previous.replaceWith(row)
    else flow.append(row)
    await Promise.resolve()
    return row
  }
  return { flow, session, press, mount }
}

const clock = () => Number(document.timeline.currentTime)
const scale = (row: HTMLElement) => {
  const transform = getComputedStyle(row).transform
  return transform === 'none' ? 1 : new DOMMatrixReadOnly(transform).a
}

test.each([[120], [120, 240], [40, 80, 120, 240]].map(times => ({ times })))('keeps the original deadline across replacements at $times', async ({ times }) => {
  const { press, mount } = conversation()
  press()
  let row = await mount()
  const first = row.getAnimations()[0]!
  await first.ready
  const start = Number(first.startTime)
  for (const time of times) {
    while (clock() - start < time) await frames(1)
    // Seek the outgoing CSS clock to the exact sample, including on a slow
    // frame. The incoming clock must still meet the original deadline.
    const outgoing = row.getAnimations()[0]
    if (outgoing) outgoing.currentTime = time
    const painted = scale(row)
    row = await mount(row, time === times.at(-1) ? '1' : undefined)
    expect(scale(row)).toBeGreaterThanOrEqual(painted)
    if (clock() - start < 320) expect(row.getAnimations()[0]?.startTime).toBeCloseTo(start, 5)
    else expect(scale(row)).toBe(1)
  }
})

test('a finished entrance stays complete across late echoes and a durable row', async () => {
  const { press, mount } = conversation()
  press()
  const first = await mount()
  const animation = first.getAnimations()[0]!
  animation.finish()
  await animation.finished
  const echo = await mount(first)
  expect(scale(echo)).toBe(1)
  expect((await mount(echo, '1')).getAnimations()).toHaveLength(0)
})

test.each(['Enter', 'click'])('two identical %s sends keep separate clocks, even during a turn', async method => {
  const { press, mount } = conversation()
  press(method)
  const first = await mount()
  const opening = first.getAnimations()[0]!
  await opening.ready
  const start = Number(opening.startTime)
  await frames(1)
  press(method)
  const second = await mount()
  const next = second.getAnimations()[0]!
  expect(Number(next.startTime)).toBeGreaterThan(Number(opening.startTime))
  expect(first.getAnimations()).toContain(opening)
  const firstRow = await mount(first, '1')
  expect(firstRow.getAnimations()[0]?.startTime).toBeCloseTo(start, 5)
  firstRow.getAnimations()[0]!.finish()
  await frames(1)
  expect(second.getAnimations()).toContain(next)
})

test('a single host commit can bring both echoes after two presses', async () => {
  const { press, mount } = conversation()
  press()
  press('click')
  const rows = await Promise.all([mount(), mount()])
  expect(rows.map(row => row.getAnimations().length)).toEqual([1, 1])
})

test.each(['Enter', 'click'])('two %s presses can precede two separate echo commits', async method => {
  const { press, mount } = conversation()
  press(method)
  press(method)
  const first = await mount()
  await frames(1)
  const second = await mount()
  expect(first.getAnimations()).toHaveLength(1)
  expect(second.getAnimations()).toHaveLength(1)
})

test('remounting a completed echo cannot spend a pending press', async () => {
  const { press, mount } = conversation()
  press()
  const first = await mount()
  const animation = first.getAnimations()[0]!
  animation.finish()
  await animation.finished
  press()
  const rebuilt = await mount(first)
  expect(scale(rebuilt)).toBe(1)
  const next = await mount()
  expect(next.getAnimations()).toHaveLength(1)
  expect((await mount(rebuilt, '1')).getAnimations()).toHaveLength(0)
})

test('a durable row can replace the echo before mutation delivery', async () => {
  const { press, flow, mount } = conversation()
  press()
  const echo = attach(flow, SUBMISSION_ECHO_SELECTOR)
  const row = await mount(echo, '1')
  expect(row.getAnimations()[0]?.startTime).toBeCloseTo(clock(), 5)
})

test.each(['playing', 'finished'])('a press during a %s echo handover belongs to the next bubble', async state => {
  const { press, mount } = conversation()
  press()
  const first = await mount()
  const animation = first.getAnimations()[0]!
  const origin = Number(animation.startTime)
  if (state === 'finished') {
    animation.finish()
    await animation.finished
  }
  first.remove()
  await frames(1)
  press()
  const confirmed = await mount(undefined, '1')
  if (state === 'finished') expect(scale(confirmed)).toBe(1)
  else expect(confirmed.getAnimations()[0]?.startTime).toBeCloseTo(origin, 5)
  expect((await mount()).getAnimations()).toHaveLength(1)
})

test('a remounted earlier turn cannot claim the next clock in the same batch', async () => {
  const { press, mount } = conversation()
  press()
  const first = await mount()
  press()
  const second = await mount()
  const start = Number(second.getAnimations()[0]!.startTime)
  const history = await mount(first, '1')
  const animation = history.getAnimations()[0]!
  animation.finish()
  await animation.finished
  const [restored, confirmed] = await Promise.all([mount(history, '1'), mount(second, '2')])
  expect(scale(restored)).toBe(1)
  expect(confirmed.getAnimations()[0]?.startTime).toBeCloseTo(start, 5)
})

test('reopening a long conversation leaves history still through both sends', async () => {
  const { flow, session, press, mount } = conversation()
  session.setAttribute(CONVERSATION_SESSION_ATTRIBUTE, 'other')
  await frames(1)
  session.setAttribute(CONVERSATION_SESSION_ATTRIBUTE, 'a')
  const history = await Promise.all(Array.from({ length: 100 }, (_, i) => mount(undefined, String(i + 1))))
  for (const turn of ['101', '102']) {
    press()
    const echo = await mount()
    const origin = Number(echo.getAnimations()[0]!.startTime)
    const row = await mount(echo, turn)
    const motion = row.getAnimations()[0]!
    expect(motion.startTime).toBeCloseTo(origin, 5)
    expect(flow.getAnimations({ subtree: true })).toEqual([motion])
    expect(history.every(item => scale(item) === 1)).toBe(true)
    motion.finish()
    await motion.finished
    history.push(row)
  }
})

test.each(['cancelled', 'running'])('a failed echo with a %s animation cannot reset its retry', async state => {
  const { press, mount } = conversation()
  press()
  const failed = await mount()
  await frames(1)
  if (state === 'cancelled') failed.getAnimations()[0]!.cancel()
  press()
  const retry = await mount(failed)
  expect(retry.getAnimations()[0]?.startTime).toBeCloseTo(clock(), 5)
})

test('the previous durable row and next echo can arrive together after a gap', async () => {
  const { press, mount } = conversation()
  press()
  const first = await mount()
  const animation = first.getAnimations()[0]!
  animation.finish()
  await animation.finished
  first.remove()
  await Promise.resolve()
  press()
  const [row, next] = await Promise.all([mount(undefined, '1'), mount()])
  expect(scale(row)).toBe(1)
  expect(next.getAnimations()).toHaveLength(1)
})

test('a failed echo cannot take the retry or a remounted history row', async () => {
  const { press, mount } = conversation()
  const history = await mount(undefined, '7')
  press()
  const rejected = await mount()
  rejected.remove()
  const restored = await mount(history, '7')
  expect(restored.getAnimations()).toHaveLength(0)
  await frames(2)
  press()
  const retry = await mount()
  const start = retry.getAnimations()[0]!.startTime
  const confirmed = await mount(retry, '8')
  expect(confirmed.getAnimations()[0]?.startTime).toBeCloseTo(Number(start), 5)
})

test('the home press survives session creation and replacement before the first frame', async () => {
  const { press, session, mount } = conversation()
  session.removeAttribute(CONVERSATION_SESSION_ATTRIBUTE)
  await frames(1)
  press()
  await frames(2)
  session.setAttribute(CONVERSATION_SESSION_ATTRIBUTE, 'new')
  const first = await mount()
  const start = clock()
  expect(first.getAnimations()[0]?.startTime).toBeCloseTo(start, 5)
  const echo = await mount(first)
  const row = await mount(echo, '1')
  expect(row.getAnimations()[0]?.startTime).toBeCloseTo(start, 5)
  expect(row.getAnimations()[0]?.effect?.getTiming().duration).toBe(320)
})

test('switching sessions releases the entrance, returning never plays history', async () => {
  const { press, session, mount } = conversation()
  press()
  const echo = await mount()
  expect(echo.getAnimations()).toHaveLength(1)
  session.setAttribute(CONVERSATION_SESSION_ATTRIBUTE, 'b')
  const other = await mount(echo)
  expect(other.getAnimations()).toHaveLength(0)
  session.setAttribute(CONVERSATION_SESSION_ATTRIBUTE, 'a')
  const history = await mount(other)
  expect(scale(history)).toBe(1)
  press()
  expect((await mount()).getAnimations()).toHaveLength(1)
})

test('an abandoned press expires without starting a clock on history or losing the retry', async () => {
  const { press, mount } = conversation()
  vi.useFakeTimers({ toFake: ['performance'] })
  cleanups.push(() => { vi.useRealTimers() })
  press()
  vi.advanceTimersByTime(5000)
  expect((await mount()).getAnimations()).toHaveLength(0)
  press()
  expect((await mount()).getAnimations()).toHaveLength(1)
})

test.each([{ motion: 'reduced' }, { messageEnter: 'flight' }, { chatSend: false }])('no growth outside full grow mode: %o', async prefs => {
  const { press, mount } = conversation()
  adoptPrefs(clampPrefs({ messageEnter: 'grow', chatSend: true, ...prefs }))
  press()
  expect(scale(await mount())).toBe(1)
})

test('an immediate retry consumes a single entrance after an unconfirmed press', async () => {
  const { press, mount } = conversation()
  press()
  press()
  const retry = await mount()
  const animation = retry.getAnimations()[0]!
  animation.finish()
  await animation.finished
  expect(scale(await mount(retry))).toBe(1)
})
