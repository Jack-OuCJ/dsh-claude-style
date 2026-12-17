/**
 * @capability mascot
 * @features mascot
 * @risk Claude Lady or Knit Girl restarts a long wind-up on every poke, misses a tickle, or jumps between standing and hanging when the reader drags her.
 */
import { spec } from '../../fixtures/behaviour.mjs'

const LIFT_PX = 4

async function prepareLady(t, motion, mascot) {
  await t.prefs({ mascot, motion })
  const knit = mascot === 'knitgirl'
  const lady = knit ? t.surface('mascot.knitgirl') : t.surface('mascot.claudegirl')
  const animation = t.surface.attribute('mascot.animation')
  const hit = knit ? t.surface('mascot.knitgirl-hit') : t.surface('mascot.claudegirl-hit')
  const strip = knit ? t.surface('mascot.knitgirl-strip') : t.surface('mascot.claudegirl-strip')
  const waitForAction = key => t.page.waitForSelector(`${lady}[${animation}="${key}"]`, { timeout: 10000 })
  await waitForAction('idle')
  await t.page.hover(hit)
  const box = await t.read.box(hit)
  t.expectThat.visible(box, `${mascot} is within reach`)
  const x = Math.round(box.left + box.width / 4)
  const right = Math.round(box.left + 3 * box.width / 4)
  const y = Math.round(box.top + box.height / 2)

  // Record the short lift and landing in the page (D92): either can finish
  // between two reads from the driver. The initial idle is outside the trace.
  const trace = await t.page.evaluateHandle(([selector, attribute, strip]) => {
    const root = document.querySelector(selector)
    const sprite = root.querySelector(strip)
    const actions = []
    const raised = {}
    new MutationObserver(() => {
      const action = root.getAttribute(attribute)
      actions.push(action)
      if (action === 'drag' || action === 'drag-land') raised[action] = !new DOMMatrixReadOnly(getComputedStyle(sprite).transform).isIdentity
    }).observe(root, { attributeFilter: [attribute] })
    return { actions, raised }
  }, [lady, animation, strip])
  const throughIdle = async () => {
    await t.page.waitForFunction(({ actions }) => actions.at(-1) === 'idle', trace, { timeout: 10000 })
    return trace.evaluate(({ actions }) => actions.splice(0))
  }
  const movePress = async distance => {
    await t.page.mouse.move(x, y)
    await t.page.mouse.down()
    await t.page.mouse.move(x + distance, y)
  }
  const translation = () => t.page.locator(lady).evaluate(root => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(root).transform)
    return [matrix.m41, matrix.m42]
  })
  return { x, right, y, hit, strip, movePress, waitForAction, throughIdle, translation, trace }
}

export default spec({ page: 'automode-hero' }, ({ test }) => {
  for (const mascot of ['claudegirl', 'knitgirl']) reactions(test, mascot)
  test('Knit Girl keeps laughing during a burst that starts before any poke is decoded', async t => {
    const { x, y, throughIdle } = await prepareLady(t, 'full', 'knitgirl')
    await t.page.mouse.click(x, y, { clickCount: 5 })
    const actions = await throughIdle()
    t.expectThat.equal(actions.slice(-2), ['tickle', 'idle'], 'late arrivals and extra taps cannot replace the laugh with a smile')
  })
})

function reactions(test, mascot) {
  const knit = mascot === 'knitgirl'
  const count = knit ? 3 : 4
  test(`${mascot}: a small slip still pokes, and ${count} quick taps tickle`, async t => {
    const { x, right, y, hit, strip, movePress, throughIdle } = await prepareLady(t, 'full', mascot)
    // Let the first poke load its sheet and play out before starting the run.
    await movePress(LIFT_PX - 1)
    await t.page.mouse.up()
    t.expectThat.equal(await throughIdle(), ['poke-left', 'idle'], 'a press below the lift threshold pokes the left cheek')
    await t.page.mouse.click(right, y)
    t.expectThat.equal(await throughIdle(), ['poke-right', 'idle'], 'a single tap on the right selects the other reaction and returns to rest')

    // Read each starting pose in the pointer event, after the player responds.
    // One mouse command keeps driver round trips out of the 450 ms click gaps.
    const starts = await t.page.evaluateHandle(([target, sheet]) => {
      const poses = []
      const sprite = document.querySelector(sheet)
      const hit = document.querySelector(target)
      let before
      let active
      hit.addEventListener('pointerup', () => {
        before = getComputedStyle(sprite).transform
        active = sprite.getAnimations()[0]
      }, true)
      hit.addEventListener('pointerup', () => poses.push({ before, after: getComputedStyle(sprite).transform, continues: active === sprite.getAnimations()[0] }))
      return poses
    }, [hit, strip])
    await t.page.mouse.click(x, y, { clickCount: count })
    const [first, second, third] = await starts.jsonValue()
    if (knit) {
      t.expectThat.equal(second.continues, true, 'a same-side repeat keeps the original smile running')
      t.expectThat.equal(second.after, second.before, 'the second tap continues the visible smile')
      t.expectThat.equal(third.after, third.before, 'the third tap joins the laugh without jumping to its peak')
    } else {
      t.expectThat.equal(second.after !== first.after, true, 'the second poke skips the first pose')
      t.expectThat.equal(third.after, second.after, 'both repeat pokes start on the same pose')
    }
    t.expectThat.equal(await throughIdle(), ['poke-left', 'tickle', 'idle'], `${count} close pokes tickle once and return to rest`)
  }, { frames: true })

  for (const motion of ['full', 'reduced', 'system']) {
    test(`dragging ${mascot} with ${motion} motion loops while held and ends without a poke`, async t => {
      if (motion === 'system') await t.page.emulateMedia({ reducedMotion: 'reduce' })
      const { strip, movePress, waitForAction, throughIdle, translation, trace } = await prepareLady(t, motion, mascot)
      const origin = await translation()
      await movePress(LIFT_PX)
      await waitForAction('drag')
      const [dx, dy] = await translation()
      if (motion === 'full') {
        t.expectThat.equal(dx > 0 && dy < 0 && [dx, dy].every(Number.isInteger), true, 'the whole mascot lifts and follows in whole pixels')
      } else t.expectThat.equal([dx, dy], origin, 'reduced motion leaves the container in place')
      // Hold through a complete swing before releasing.
      await t.page.waitForFunction(selector => document.querySelector(selector).getAnimations().some(animation => {
        const timing = animation.effect.getComputedTiming()
        return animation.playState === 'running' && timing.iterations === Infinity && timing.currentIteration > 0
      }), strip, { timeout: 10000 })
      await t.page.mouse.up()
      const expected = motion === 'full' ? ['drag-lift', 'drag', 'drag-land', 'idle'] : ['drag', 'idle']
      t.expectThat.equal(await throughIdle(), expected, 'only full motion adds a lift and landing, and releasing never pokes')
      if (knit && motion === 'full') {
        t.expectThat.equal(await trace.evaluate(({ raised }) => raised), { drag: true, 'drag-land': true }, 'swing and landing start raised, without a resting frame in between')
      }
      t.expectThat.equal(await translation(), origin, 'the container returns to its starting point')
    })
  }
}
