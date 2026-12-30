/**
 * @capability model-picker
 * @features model
 * @risk Removing a recent row selects it, drops another provider's model, loses keyboard focus or brings the row back on reload.
 */
import { spec } from '../../fixtures/behaviour.mjs'

const account = 'DeepSeek V4.1 Flash'
const gateway = 'Gateway Flash'
const more = t => t.page.getByRole('menuitem', { name: 'More models' })
const remove = t => t.page.getByRole('menuitem', { name: /^Remove .* from recents/ })
const undo = t => t.page.getByRole('menuitem', { name: 'Undo' })
const focused = locator => locator.evaluate(element => element === document.activeElement)

async function open(t) {
  await t.page.locator(t.surface('model.trigger')).click()
  await t.settle()
}

async function pick(t, name) {
  await more(t).click()
  await t.page.locator(t.surface('model.sub-card')).getByRole('menuitemradio', { name }).click()
  await t.settle()
  await open(t)
}

async function names(t) {
  return t.page.locator(t.surface('model.row')).evaluateAll(rows => rows.map(row => row.ariaLabel))
}

export default spec({ page: 'model-account', bands: ['wide', 'phone'] }, ({ test }) => {
  test('remove by keyboard, undo in place, clear, reload and explicitly pick the same seat again', async t => {
    await t.prefs({ quickProviders: [] })
    await open(t)
    // Both providers serve deepseek-flash. Only the display names differ.
    await pick(t, gateway)
    await pick(t, account)
    const rows = t.page.locator(t.surface('model.row'))
    await rows.last().focus()
    await t.page.keyboard.press('ArrowDown')
    t.expectThat.equal(await focused(remove(t).last()), true, 'the keyboard reaches the independent remove action')
    t.expectThat.equal(await remove(t).last().evaluate(button => getComputedStyle(button).opacity), '1', 'the focused action is visible')
    await t.page.keyboard.press('Space')
    await t.settle()
    t.expectThat.equal(await names(t), [account], 'the other provider stays selected')
    t.expectThat.equal(await focused(rows.first()), true, 'the adjacent model receives focus')
    t.expectThat.equal(await rows.first().getAttribute('aria-checked'), 'true', 'removing the gateway did not select it')
    await undo(t).click()
    t.expectThat.equal(await names(t), [account, gateway], 'undo restores the original order')
    await rows.last().hover()
    t.expectThat.equal(await remove(t).last().evaluate(button => getComputedStyle(button).opacity), '1', 'hovering the option reveals its action')
    await remove(t).last().click()
    await remove(t).first().click()
    t.expectThat.equal(await focused(more(t)), true, 'More models stays reachable when the list empties')
    t.expectThat.equal(await t.page.getByRole('status').filter({ hasText: account }).count(), 1, 'the undo notice names the removed model')
    t.expectThat.equal(await t.page.locator(t.surface('model.trigger')).getAttribute('aria-label'), `Select model, currently ${account}`, 'removing the current model leaves the seat unchanged')
    await undo(t).click()
    t.expectThat.equal(await names(t), [account], 'only the most recent removal is undone')
    await remove(t).first().click()
    await t.page.keyboard.press('Escape')
    await open(t)
    t.expectThat.equal(await names(t), [], 'reopening does not insert the current seat')
    await t.page.reload({ waitUntil: 'domcontentloaded' })
    await t.page.waitForFunction(() => window.__smoke !== undefined)
    await t.prefs({ quickProviders: [] })
    await open(t)
    t.expectThat.equal(await names(t), [], 'reloading keeps the list empty')
    await pick(t, account)
    t.expectThat.equal(await names(t), [account], 'reselecting the current seat restores one recent row')
    await t.page.evaluate(() => { window.__dshSmokeHost.modelDirectories.directoryFor('smoke-session').deferProjection = true })
    await more(t).click()
    await t.page.locator(t.surface('model.sub-card')).getByRole('menuitemradio', { name: gateway }).click()
    await t.page.evaluate(() => window.__dshSmokeHost.modelDirectories.directoryFor('smoke-session').publishSelection())
    await t.settle()
    await open(t)
    t.expectThat.equal(await names(t), [gateway, account], 'a late projection restores the selected provider exactly once')
  })

  test('the five most recent models keep separate touch targets even with long names', async t => {
    await t.prefs({ quickProviders: [] })
    const models = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth with a very long model name and extended context for programming']
    await t.page.evaluate(names => {
      const directory = window.__dshSmokeHost.modelDirectories.directoryFor('smoke-session')
      directory.replaceGroups([...directory.store.getSnapshot().groups, {
        id: 'long', name: 'Provider with a very long display name', models: names.map(name => ({ id: name, name })),
      }])
    }, models)
    for (const model of models) {
      await t.page.evaluate(model => window.__dshSmokeHost.modelDirectories.directoryFor('smoke-session').select({ provider: 'long', model }), model)
      await t.settle()
    }
    const cdp = await t.page.context().newCDPSession(t.page)
    try {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })
      await open(t)
      const expected = models.slice(1).reverse()
      t.expectThat.equal(await names(t), expected, 'the oldest model falls off after five newer selections')
      const action = remove(t).first()
      t.expectThat.equal(await action.evaluate(button => getComputedStyle(button).opacity), '1', 'touch shows removal without hover')
      const box = await action.boundingBox()
      const row = await t.page.locator(t.surface('model.row')).first().boundingBox()
      t.expectThat.equal(row.x + row.width <= box.x, true, 'the model and check end before the removal target')
      const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await undo(t).waitFor({ state: 'visible' })
      t.expectThat.equal(await names(t), expected.slice(1), 'a tap removes the current model without selecting a neighbour')
      await undo(t).click()
      t.expectThat.equal(await names(t), expected, 'undo restores the five distinct entries in order')
    } finally {
      await cdp.detach()
    }
  })
})
