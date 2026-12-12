/**
 * The model picker's first level with no API key configured: the account model
 * in force leads as a recently used row, the quick provider the reader chose
 * follows under its rule, and a model picked there moves to the front of the
 * recent rows. Every provider no one chose, the account included, stays behind
 * More models.
 *
 * @capability model-picker
 * @features model
 * @risk The first level keeps a provider the reader never chose in a fixed place, or a model the reader just used does not lead it the next time it opens.
 */
import { spec } from '../../fixtures/behaviour.mjs'

const trigger = (t) => t.page.locator(t.surface('model.trigger'))

/** The words each first-level row is addressed by, in the order the level lists them. */
function firstLevelNames(t) {
  // A row's label draws a vendor's lockup in place of its word, so the names
  // are read off the rows rather than out of their text.
  return t.page.locator(t.surface('model.row')).evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-label')))
}

export default spec({ page: 'model-account' }, ({ test }) => {
  test('the model in force leads the first level as a recent row, and the chosen provider follows under its rule', async (t) => {
    await trigger(t).click()
    await t.settle()
    const firstLevel = await firstLevelNames(t)
    t.expectThat.equal(firstLevel, ['DeepSeek V4.1 Flash', 'GLM-5.3'], 'the recent row leads and the chosen provider follows')
    t.expectThat.equal(await t.read.text(t.surface('model.rule')), 'Z.ai', 'the only rule names the chosen provider')
    t.expectThat.equal(await t.page.locator(t.surface('model.row')).first().getAttribute('aria-checked'), 'true', 'the account model is the one in force')
  })

  test('every provider no one chose stays behind More models, the account included', async (t) => {
    await trigger(t).click()
    await t.settle()
    await t.page.getByRole('menuitem', { name: 'More models' }).click()
    await t.settle()
    const secondLevel = await t.page.locator(t.surface('model.sub-row')).allInnerTexts()
    t.expectThat.equal(secondLevel.some((row) => row.includes('Gateway Flash')), true, `the gateway is behind More models (${JSON.stringify(secondLevel)})`)
    t.expectThat.equal(secondLevel.some((row) => row.includes('DeepSeek V4.1 Flash')), true, 'the account is behind More models')
    t.expectThat.equal(secondLevel.some((row) => row.includes('GLM-5.3')), false, 'the chosen provider is not listed again')
  })

  test('a picked model moves to the front of the recent rows', async (t) => {
    await trigger(t).click()
    await t.settle()
    await t.page.getByRole('menuitem', { name: 'More models' }).click()
    await t.settle()
    await t.page.locator(t.surface('model.sub-row')).filter({ hasText: 'Gateway Flash' }).click()
    await t.page.waitForFunction((selector) => (document.querySelector(selector)?.textContent ?? '').includes('Gateway Flash'), t.surface('model.trigger'), { timeout: 4000 })
    await t.settle()
    await trigger(t).click()
    await t.settle()
    t.expectThat.equal(await firstLevelNames(t), ['Gateway Flash', 'DeepSeek V4.1 Flash', 'GLM-5.3'], 'the picked model leads, the one before it follows')
  })
})
