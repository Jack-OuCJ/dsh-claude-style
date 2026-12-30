/**
 * @capability model-picker
 * @features model
 * @risk An empty recent list strands the reader without the catalog, or a second window brings back a removed model from its stale list.
 */
import { spec } from '../../fixtures/behaviour.mjs'

const account = 'DeepSeek V4.1 Flash'
const removeAccount = page => page.getByRole('menuitem', { name: `Remove ${account} from recents` })
const more = page => page.getByRole('menuitem', { name: 'More models' })

async function openPicker(t) {
  await t.page.click(t.surface('model.trigger'))
  await t.settle()
}

async function selectAccount(t) {
  await more(t.page).click()
  const catalog = t.page.locator(t.surface('model.sub-card'))
  await catalog.getByRole('menuitemradio', { name: account }).click()
  await t.settle()
  await openPicker(t)
  t.expectThat.equal(await removeAccount(t.page).count(), 1, 'the explicit selection restores exactly one recent entry')
}

export default spec({ page: 'model-account' }, ({ test }) => {
  test('More models remains reachable after clearing recents with every provider chosen as a shortcut', async t => {
    await t.page.evaluate(() => {
      const directory = window.__dshSmokeHost.modelDirectories.directoryFor('smoke-session')
      directory.replaceGroups(directory.store.getSnapshot().groups.filter(group => group.id !== 'ocg'))
    })
    await t.prefs({ quickProviders: ['deepseek-account', 'zai'] })
    await openPicker(t)
    t.expectThat.equal(await t.page.locator(t.surface('model.rule')).count(), 2, 'both available providers are shortcuts')
    await removeAccount(t.page).click()
    await t.settle()
    t.expectThat.equal(await more(t.page).count(), 1, 'the empty recent list offers the full catalog')
    await selectAccount(t)
  })

  test('another window can change seats without restoring a model removed here', async t => {
    await t.prefs({ quickProviders: [] })
    const other = await t.page.context().newPage()
    try {
      await other.goto(t.page.url(), { waitUntil: 'domcontentloaded' })
      await other.waitForFunction(() => window.__smoke !== undefined)
      await other.evaluate(() => window.__dshSmokeProbe.settle())
      const trigger = other.locator(t.surface('model.trigger'))
      t.expectThat.equal(await trigger.getAttribute('aria-label'), `Select model, currently ${account}`, 'both windows start on the same seat')
      await openPicker(t)
      await removeAccount(t.page).click()
      await t.page.keyboard.press('Escape')
      await other.evaluate(() => window.__dshSmokeHost.modelDirectories.directoryFor('smoke-session').select({ provider: 'ocg', model: 'deepseek-flash' }))
      await other.evaluate(() => window.__dshSmokeProbe.settle())
      await openPicker(t)
      const rows = await t.page.locator(t.surface('model.row')).evaluateAll(items => items.map(item => item.ariaLabel))
      t.expectThat.equal(rows, ['Gateway Flash'], 'the other window added its new seat and kept the removal')
      await selectAccount(t)
      t.expectThat.equal(await t.page.locator(t.surface('model.row')).count(), 2, 'restoring the account keeps the other provider')
    } finally {
      await other.close()
    }
  })
})
