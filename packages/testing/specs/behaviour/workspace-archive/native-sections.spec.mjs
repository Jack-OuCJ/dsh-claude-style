/**
 * @capability workspace-archive
 * @features workspace, active-shelf, date-groups, search
 * @risk The legacy theme controls replace the native sections, force a saved flat view, or leave an empty search row.
 */
import { spec } from '../../fixtures/behaviour.mjs'
import { mountNativeSections, mountSection, readNativeView, restartWithLegacyDateBackup, setNativeView } from '../../fixtures/workspace-switch.mjs'

export default spec({ page: 'switches' }, ({ test }) => {
  test('the legacy controls yield when the native list seat mounts', async t => {
    await mountSection(t)
    const menu = t.surface('workspace.view-menu-trigger')
    const bell = t.surface('active-shelf.date-toggle')
    const mode = t.surface.attribute('date-groups.mode')
    t.expectThat.equal(await t.read.count(menu), 1, 'the legacy view menu is available')
    await t.page.locator(bell).first().evaluate(button => button.click())
    await t.settle()
    t.expectThat.equal(await t.read.attribute('body', mode), '', 'the legacy bell opens the date view')
    t.expectThat.equal((await readNativeView(t)).groupBy, 'flat', 'the legacy date view arranges a flat host list')

    await mountNativeSections(t)
    t.expectThat.absent(await t.read.count(bell), 'the native host does not get a theme date toggle')
    t.expectThat.absent(await t.read.count(menu), 'the native host does not get the legacy title menu')
    t.expectThat.absent(await t.read.attribute('body', mode), 'the old theme no longer groups dates')
    t.expectThat.equal((await readNativeView(t)).groupBy, 'workspace', 'the temporary flat grouping is handed back')
  })

  test('only the old date backup restores the native grouping', async t => {
    await mountSection(t)
    await mountNativeSections(t)
    await restartWithLegacyDateBackup(t)
    t.expectThat.equal((await readNativeView(t)).groupBy, 'workspace-tree', 'the old date view restores its saved grouping once')

    await setNativeView(t, 'workspace-tree', 'only')
    t.expectThat.equal(await readNativeView(t), { groupBy: 'workspace-tree', archivedFilter: 'only' }, 'the native archived filter retains its grouping')
    t.expectThat.absent(await t.read.count(t.surface('workspace.archived-list')), 'the native archive keeps its owner')

    await setNativeView(t, 'flat', 'show')
    t.expectThat.equal(await readNativeView(t), { groupBy: 'flat', archivedFilter: 'show' }, 'a deliberate flat selection survives switching to all conversations')
  })

  test('standalone search leaves no native row in flow and takes the native focus handoff', async t => {
    await mountNativeSections(t)
    const search = t.host('sidebar.search-row')
    await t.prefs({ sidebarSearch: true, searchStyle: 'icon' })
    t.expectThat.visible(await t.read.box(search), 'icon mode keeps the native search row')
    await t.prefs({ searchStyle: 'standalone' })
    t.expectThat.equal(await t.read.computed(search, 'position'), 'absolute', 'the independent native search row leaves the sidebar layout')
    t.expectThat.absent(await t.read.box(search), 'the native search row is visually hidden')
    await t.page.locator(`${search} input`).focus()
    await t.page.locator(t.surface('search.palette-input')).waitFor({ state: 'attached' })
  })
})
