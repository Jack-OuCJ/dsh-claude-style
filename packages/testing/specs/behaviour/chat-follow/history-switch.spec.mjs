/**
 * @capability chat-follow
 * @features chat-follow, chat-reveal, chat-history
 * @risk A loading hint arms the stream slide and a short reply replays when its session opens.
 */
import { spec } from '../../fixtures/behaviour.mjs'
import { ASSISTANT_STEP_KIND, CONVERSATION_SESSION_ATTRIBUTE, FLOW_KIND_ATTRIBUTE, FOLLOWING_TAIL_ATTRIBUTE, PHASE_ATTRIBUTE, STREAMING_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'

export default spec({ page: 'chat-follow' }, ({ test }) => {
  test('an empty column or an error without transcript rows is released and a later switch still works', async t => {
    const flow = t.host('chat.flow')
    const phase = PHASE_ATTRIBUTE
    const session = CONVERSATION_SESSION_ATTRIBUTE
    await t.page.evaluate(({ flow, phase, session }) => {
      const column = document.querySelector(flow)
      const owner = column.closest(`[${session}]`) ?? column.parentElement
      owner.parentElement.setAttribute(phase, 'active')
      owner.setAttribute(session, 'empty')
      column.replaceChildren()
    }, { flow, phase, session })
    const settled = () => t.page.waitForFunction(selector => getComputedStyle(document.querySelector(selector)).opacity === '1', flow)
    await settled()
    await t.page.evaluate(({ flow, session }) => {
      const column = document.querySelector(flow)
      const owner = column.closest(`[${session}]`)
      const error = document.createElement('div')
      error.textContent = 'History unavailable'
      owner.setAttribute(session, 'failed')
      column.replaceChildren(error)
    }, { flow, session })
    await settled()
    t.expectThat.equal(await t.page.locator(flow).first().innerText(), 'History unavailable', 'the host error remains readable')
  })

  test('history mounts at rest and the next streamed line moves and fades', async t => {
    await t.prefs({ chatAnimations: true, motion: 'full' })
    const result = await t.page.evaluate(async ({ flow, scroll, session, follow, phase, kind, answer, streaming }) => {
      const scroller = document.querySelector(scroll)
      const previous = scroller.querySelector(flow)
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
      const visible = element => element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      const highlighted = element => [...CSS.highlights.values()].some(set => [...set].some(range => element.contains(range.startContainer)))
      const owner = scroller.closest(`[${session}]`) ?? scroller
      owner.parentElement.setAttribute(phase, 'active')
      owner.setAttribute(session, 'earlier')
      await frame()
      const column = previous.cloneNode(false)
      const hint = document.createElement('div')
      hint.textContent = 'Loading history'
      column.append(hint)
      previous.parentElement.setAttribute(follow, '')
      previous.replaceWith(column)
      owner.setAttribute(session, 'opening')
      await Promise.resolve()
      const hintVisible = visible(hint)
      await frame()
      await frame()
      const row = document.createElement('div')
      row.setAttribute(kind, answer)
      row.setAttribute(streaming, '')
      row.textContent = 'Already here'
      row.style.height = `${scroller.clientHeight * 2}px`
      column.replaceChildren(row)
      const pin = () => { scroller.scrollTop = scroller.scrollHeight }
      await Promise.resolve()
      const deadline = performance.now() + 5000
      const sample = () => ({ visible: visible(row), fades: highlighted(row), slides: column.getAnimations().length > 0 })
      const history = [sample()]
      // The host can restore after the first size delivery. Until the pin the
      // top of this tall row must never be presented as the reading position.
      const restoreAt = performance.now() + 1100
      while (performance.now() < restoreAt) {
        await frame()
        history.push(sample())
      }
      const premature = history.some(entry => entry.visible)
      pin()
      do {
        await frame()
        if (performance.now() > deadline) throw new Error('history never became visible')
        history.push(sample())
      } while (!history.at(-1).visible)
      const replayed = history.some(entry => entry.fades || entry.slides)
      const pinned = scroller.scrollTop > 0 && scroller.scrollTop === scroller.scrollHeight - scroller.clientHeight
      row.firstChild.appendData(' and new words')
      row.style.height = `${scroller.clientHeight * 3}px`
      pin()
      const live = []
      do {
        await frame()
        live.push(sample())
      } while (performance.now() < deadline && !(live.some(x => x.slides) && live.some(x => x.fades)))
      return { hintVisible, premature, replayed, pinned, slides: live.some(x => x.slides), fades: live.some(x => x.fades) }
    }, {
      flow: t.host('chat.flow'), scroll: t.host('chat.scroller'), session: CONVERSATION_SESSION_ATTRIBUTE,
      follow: FOLLOWING_TAIL_ATTRIBUTE, phase: PHASE_ATTRIBUTE, kind: FLOW_KIND_ATTRIBUTE, answer: ASSISTANT_STEP_KIND, streaming: STREAMING_ATTRIBUTE,
    })
    t.expectThat.equal(result, { hintVisible: true, premature: false, replayed: false, pinned: true, slides: true, fades: true }, 'only live growth is animated')
  })
})
