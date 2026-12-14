/**
 * @capability mascot
 * @features mascot
 * @risk Claude Lady restarts a long wind-up on every poke, misses a tickle, or jumps between standing and hanging when the reader drags her.
 */
import { spec } from '../../fixtures/behaviour.mjs'

const LIFT_PX = 4

async function prepareLady(t, motion) {
  await t.prefs({ mascot: 'claudegirl', motion })
  const lady = t.surface('mascot.claudegirl')
  const animation = t.surface.attribute('mascot.animation')
  const hit = t.surface('mascot.claudegirl-hit')
  const strip = t.surface('mascot.claudegirl-strip')
  const waitForAction = key => t.page.waitForSelector(`${lady}[${animation}="${key}"]`, { timeout: 10000 })
  await waitForAction('idle')
  await t.page.hover(hit)
  const box = await t.read.box(hit)
  t.expectThat.visible(box, 'Claude Lady is within reach')
  const x = Math.round(box.left + box.width / 4)
  const y = Math.round(box.top + box.height / 2)

  // Record the short lift and landing in the page (D92): either can finish
  // between two reads from the driver. The initial idle is outside the trace.
  const trace = await t.page.evaluateHandle(([selector, attribute]) => {
    const root = document.querySelector(selector)
    const actions = []
    new MutationObserver(() => actions.push(root.getAttribute(attribute)))
      .observe(root, { attributeFilter: [attribute] })
    return actions
  }, [lady, animation])
  const throughIdle = async () => {
    await t.page.waitForFunction(actions => actions.at(-1) === 'idle', trace, { timeout: 10000 })
    return trace.evaluate(actions => actions.splice(0))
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
  return { x, y, hit, strip, movePress, waitForAction, throughIdle, translation }
}

export default spec({ page: 'automode-hero' }, ({ test }) => {
  test('a small slip still pokes, repeat pokes skip the wind-up and the fourth tickles', async t => {
    const { x, y, hit, strip, movePress, throughIdle } = await prepareLady(t, 'full')
    // Let the first poke load its sheet and play out before starting the run.
    await movePress(LIFT_PX - 1)
    await t.page.mouse.up()
    t.expectThat.equal(await throughIdle(), ['poke-left', 'idle'], 'a press below the lift threshold pokes the left cheek')

    // Read each starting pose in the pointer event, after the player responds.
    // One mouse command keeps driver round trips out of the 450 ms click gaps.
    const starts = await t.page.evaluateHandle(([target, sheet]) => {
      const poses = []
      const sprite = document.querySelector(sheet)
      document.querySelector(target).addEventListener('pointerup', () => poses.push(getComputedStyle(sprite).transform))
      return poses
    }, [hit, strip])
    await t.page.mouse.click(x, y, { clickCount: 4 })
    const [first, second, third] = await starts.jsonValue()
    t.expectThat.equal(second !== first, true, `the second poke skips the first pose (${first} then ${second})`)
    t.expectThat.equal(third, second, 'both repeat pokes start on the same pose')
    t.expectThat.equal(await throughIdle(), ['poke-left', 'tickle', 'idle'], 'four close pokes tickle once and return to rest')
  }, { frames: true })

  for (const motion of ['full', 'reduced', 'system']) {
    test(`dragging Claude Lady with ${motion} motion loops while held and ends without a poke`, async t => {
      if (motion === 'system') await t.page.emulateMedia({ reducedMotion: 'reduce' })
      const { strip, movePress, waitForAction, throughIdle, translation } = await prepareLady(t, motion)
      const origin = await translation()
      await movePress(LIFT_PX)
      await waitForAction('drag')
      const [dx, dy] = await translation()
      if (motion === 'full') {
        t.expectThat.equal(dx > 0 && dy < 0 && [dx, dy].every(Number.isInteger), true, 'the whole mascot lifts and follows in whole pixels')
      } else t.expectThat.equal([dx, dy], origin, 'reduced motion leaves the container in place')
      // The first swing enters once before the sustained part repeats.
      await t.page.waitForFunction(selector => document.querySelector(selector).getAnimations().some(animation => {
        const timing = animation.effect.getComputedTiming()
        return animation.playState === 'running' && timing.iterations === Infinity && timing.currentIteration > 0
      }), strip, { timeout: 10000 })
      await t.page.mouse.up()
      const expected = motion === 'full' ? ['drag-lift', 'drag', 'drag-land', 'idle'] : ['drag', 'idle']
      t.expectThat.equal(await throughIdle(), expected, 'only full motion adds a lift and landing, and releasing never pokes')
      t.expectThat.equal(await translation(), origin, 'the container returns to its starting point')
    })
  }
})
