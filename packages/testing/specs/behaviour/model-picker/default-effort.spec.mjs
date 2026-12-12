/**
 * A session the host has never prompted starts on the reader's default
 * reasoning level: the model picker commits it once the session's catalog
 * names the seat, matched to the rungs the seated model offers, and leaves a
 * session that has been prompted, or a reader who keeps the last level, alone.
 *
 * @capability model-picker
 * @features model, effort
 * @risk A new session opens on whatever level the last session left behind although the reader set a default, or a session already under way has its level rewritten under the reader.
 */
import { spec } from '../../fixtures/behaviour.mjs'
import { openSlider, stopX } from '../../fixtures/effort-slider.mjs'

/** The level's words on the seat's trigger, or null while it is not drawn. */
function seatLevel(t) {
  return t.page.evaluate((selector) => document.querySelector(selector)?.firstElementChild?.textContent ?? null, t.surface('effort.trigger'))
}

export default spec({ page: 'effort' }, ({ test }) => {
  for (const [preference, blank, level, reading] of [
    ['medium', true, 'Medium', 'a blank session starts on the level the reader set'],
    ['xhigh', true, 'Max', 'a level the model lacks lands on the closest rung'],
    ['model', true, 'High', 'the model default puts a blank session on the model\'s own level'],
    ['last', true, 'Max', 'keeping the last level leaves a blank session where it stands'],
    ['medium', false, 'Max', 'a session already prompted keeps its level'],
  ]) {
    test(reading, async (t) => {
      t.expectThat.equal(await seatLevel(t), 'Max', 'the page opens on the strongest level in force')
      await t.prefs({ defaultEffort: preference })
      await t.page.evaluate((isBlank) => { window.__sessionSummary.list(isBlank) }, blank)
      await t.settle()
      t.expectThat.equal(await seatLevel(t), level, `the level the session starts on (${await seatLevel(t)})`)
    })
  }

  test('a level the reader nudges on a blank session stands', async (t) => {
    await t.prefs({ defaultEffort: 'medium' })
    await t.page.evaluate(() => { window.__sessionSummary.list(true) })
    await t.settle()
    t.expectThat.equal(await seatLevel(t), 'Medium', 'the blank session took the default')
    // Low, Medium, High, Max: the model names its own default, so no Default rung leads.
    const { track, knob, y } = await openSlider(t, 4)
    await t.page.mouse.click(stopX(track, knob, 1), y)
    await t.settle()
    await t.page.evaluate(() => { window.__sessionSummary.list(true) })
    await t.settle()
    t.expectThat.equal(await seatLevel(t), 'Max', `the nudged level stands (${await seatLevel(t)})`)
  })
})
