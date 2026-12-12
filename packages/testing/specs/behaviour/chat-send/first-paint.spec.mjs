/**
 * The host's optimistic echo and its settled replacement must stay hidden
 * while a send is taking flight, even when either arrives with a large mount.
 *
 * @capability chat-send
 * @features chat-send
 * @risk The reader sees the sent message at its destination before takeoff or beside the stand-in during flight.
 */
import { spec, host, surface } from '../../fixtures/behaviour.mjs'

const CARD = host('composer.card')
const FIELD = host('composer.input')
const FLOW_ATTR = host.attribute('chat.flow')
const ECHO_ATTR = host.attribute('composer.echo')
const BUBBLE_ATTR = host.attribute('chat.message-bubble')
const USER_ATTR = host('chat.user-row')
const USER_KIND = host('chat.user-kind')
const GHOST = `[${surface.attribute('chat-send.stand-in')}]`

function readSend(t, heavyMount) {
  return t.page.evaluate(async ({ card, field, flowAttr, echoAttr, bubbleAttr, userAttr, userKind, ghost, heavyMount }) => {
    const composer = document.querySelector(card)
    const input = composer.querySelector(field)
    const flow = document.createElement('div')
    flow.setAttribute(flowAttr, '')
    composer.before(flow)

    const message = 'A message in flight'
    const bubble = document.createElement('div')
    bubble.setAttribute(bubbleAttr, '')
    bubble.style.cssText = 'width:220px;background:rgb(240,240,240);border-radius:18px;padding:8px 12px;font-size:15px;line-height:24px'
    bubble.textContent = message
    const echo = document.createElement('div')
    echo.setAttribute(echoAttr, '')
    echo.append(bubble)
    const row = document.createElement('div')
    row.setAttribute(userAttr, userKind)
    const rowBody = document.createElement('div')
    const settledBubble = bubble.cloneNode(true)
    rowBody.append(settledBubble)
    row.append(rowBody)

    const standIns = () => document.querySelectorAll(ghost).length
    const beforePaint = (mount, read) => new Promise(resolve => requestAnimationFrame(() => {
      // A large mount defers ordinary observers to a later task (D40). Sample
      // after mutation delivery in this frame, before that task can run.
      const history = document.createElement('div')
      history.append(...Array.from({ length: 128 }, () => document.createElement('div')))
      flow.append(history)
      mount()
      queueMicrotask(() => queueMicrotask(() => resolve(read())))
    }))
    input.textContent = message
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    input.textContent = ''
    const waitForTakeoff = async () => (await window.__dshSmokeProbe.until(
      standIns, frames => frames.at(-1) > 0, 'the send stand-in to take off',
    )).at(-1)
    if (heavyMount === 'echo') {
      const echoVisibility = await beforePaint(() => flow.append(echo), () => getComputedStyle(bubble).visibility)
      return { echoVisibility, standIns: await waitForTakeoff() }
    }

    flow.append(echo)
    await waitForTakeoff()
    return beforePaint(() => echo.replaceWith(row), () => ({
      rowVisibility: getComputedStyle(settledBubble).visibility,
      standIns: standIns(),
    }))
  }, { card: CARD, field: FIELD, flowAttr: FLOW_ATTR, echoAttr: ECHO_ATTR, bubbleAttr: BUBBLE_ATTR, userAttr: USER_ATTR, userKind: USER_KIND, ghost: GHOST, heavyMount })
}

export default spec({ page: 'chat-send' }, ({ test }) => {
  test('a large mount hides the optimistic echo before its first paint', async t => {
    const frame = await readSend(t, 'echo')
    t.expectThat.equal(frame, { echoVisibility: 'hidden', standIns: 1 }, 'the echo starts hidden and one stand-in takes flight')
  })

  test('a large replacement stays hidden until the send lands', async t => {
    const frame = await readSend(t, 'row')
    t.expectThat.equal(frame, { rowVisibility: 'hidden', standIns: 1 }, 'the replacement starts hidden while the stand-in flies')
    await t.page.locator(GHOST).waitFor({ state: 'detached', timeout: 8000 })
    t.expectThat.visible(await t.read.box(`[${FLOW_ATTR}] [${USER_ATTR}="${USER_KIND}"] [${BUBBLE_ATTR}]`), 'the settled bubble is drawn after landing')
  })
})
