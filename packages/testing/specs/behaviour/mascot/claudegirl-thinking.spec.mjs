/**
 * @capability mascot
 * @features mascot
 * @risk Claude Lady or Knit Girl keeps lowering and raising her hand during a long reasoning turn, or jumps straight from chin in hand to typing.
 */
import { CONVERSATION_PARTS } from '@dsh-claude-style/engine/parts-table'
import { host, spec } from '../../fixtures/behaviour.mjs'
import { partClass } from '../../fixtures/parts.mjs'

const session = 'smoke-deepy'

export default spec({ page: 'crab-states' }, ({ test }) => {
  for (const mascot of ['claudegirl', 'knitgirl']) test(`${mascot} raises her hand once, holds her chin through reasoning and lowers her hand before typing`, async t => {
    const knit = mascot === 'knitgirl'
    await t.prefs({ mascot, mascotScope: 'all', motion: 'full' })
    await t.page.evaluate(markup => document.body.insertAdjacentHTML('beforeend', markup), `
      <div ${host('shell.phase')}="active" ${host.attribute('chat.scroller')} style="padding-top: 10rem">
        <div ${host('conversation.session-attribute')}="${session}">
          <div ${host.attribute('composer.seat')}><div class="${partClass(CONVERSATION_PARTS, 'composer-stack')}">input</div></div>
        </div>
      </div>`)
    const lady = knit ? t.surface('mascot.knitgirl') : t.surface('mascot.claudegirl')
    const selector = knit ? t.surface('mascot.knitgirl-strip') : t.surface('mascot.claudegirl-strip')
    const action = t.surface.attribute('mascot.animation')
    const root = await t.page.waitForSelector(`${lady}[${action}="idle"]`)

    // Capture the opening on the sheet change (D92). A driver round trip can outlast it.
    const trace = await root.evaluateHandle((node, { action, selector, session }) => {
      const strip = node.querySelector(selector)
      const record = { strip, ready: [] }
      const sampleImage = () => {
        const image = strip.querySelector('img')
        record.ready.push([node.getAttribute(action), Boolean(image?.complete && image.naturalWidth && image.naturalHeight)])
      }
      sampleImage()
      const observer = new MutationObserver(() => {
        sampleImage()
        if (node.getAttribute(action) === 'typing') observer.disconnect()
        if (node.getAttribute(action) !== 'thinking') return
        const { effect } = strip.getAnimations()[0]
        record.opening = effect.getKeyframes().map(frame => frame.transform)
        record.once = effect.getTiming().iterations === 1
      })
      observer.observe(node, { attributeFilter: [action] })
      window.__deepy.setStatus(session, { running: true })
      window.__deepy.setTurn('reasoning')
      return record
    }, { action, selector, session })
    await t.page.waitForFunction(({ strip, opening }) => opening && strip.getAnimations().some(animation => {
      const timing = animation.effect.getComputedTiming()
      return animation.playState === 'running' && timing.iterations === Infinity && timing.currentIteration > 0
    }), trace, { timeout: 10000 })

    const { raisedOnce, held, released, pace } = await trace.evaluate(({ strip, opening, once }) => {
      const poses = animation => animation.effect.getKeyframes().map(frame => frame.transform)
      const active = strip.getAnimations()[0]
      const loop = poses(active)
      const pace = active.effect.getTiming().duration / (loop.length - 1)
      window.__deepy.setTurn('text')
      const exit = strip.getAnimations()[0]
      return {
        raisedOnce: once && new Set(opening).size > 1,
        pace,
        held: !loop.includes(opening[0]),
        released: exit?.effect.getTiming().iterations === 1 && new Set(poses(exit).filter(pose => !loop.includes(pose))).size > 1,
      }
    })
    t.expectThat.equal(raisedOnce, true, 'the opening plays once')
    t.expectThat.equal(held, true, 'the reasoning loop never returns to the opening pose')
    if (knit) t.expectThat.equal(Math.abs(pace - 1000 / 60) < 0.001, true, 'Knit Girl holds each drawing for one sixtieth of a second')
    t.expectThat.equal(released, true, 'the hand passes through distinct release poses outside the loop')
    await t.page.waitForSelector(`${lady}[${action}="typing"]`, { timeout: 10000 })
    if (knit) {
      t.expectThat.equal(await trace.evaluate(({ ready }) => ready), [['idle', true], ['thinking', true], ['typing', true]],
        'each sheet change presents a loaded image on the same strip')
    }
  })
})
