/**
 * @capability workspace-archive
 * @features workspace
 * @risk Native archive rows lose deletion or expose it outside an archived-only sidebar or after the target leaves the archive.
 */
import { spec } from '../../fixtures/behaviour.mjs'
import { mountNativeSections, setNativeView, setupArchiveMenu } from '../../fixtures/workspace-switch.mjs'

const resolve = (t, id) => t.page.evaluate(key => window.__archiveMenu.resolve(key), id)
const select = t => t.page.evaluate(() => window.__archiveMenu.pick())
const opener = t => t.page.getByRole('button', { name: 'Menu for archived' })

export default spec({ page: 'switches' }, ({ test }) => {
  test('delete is available only from a native archived-only row menu', async t => {
    await setupArchiveMenu(t)
    t.expectThat.equal(await t.page.evaluate(() => window.__archiveMenu.hasProvider()), false, 'the old sidebar registers no native action')
    await mountNativeSections(t)
    await t.page.evaluate(() => window.__archiveMenu.addRows())
    await t.page.getByRole('button', { name: 'Outside sidebar' }).focus()
    await setNativeView(t, 'workspace', 'only')
    t.expectThat.absent(await resolve(t, 'archived'), 'a menu outside the sidebar does not expose deletion')
    await t.page.getByRole('button', { name: 'Menu for ordinary' }).focus()
    t.expectThat.absent(await resolve(t, 'ordinary'), 'an unarchived conversation cannot be deleted')
    await t.page.getByRole('button', { name: 'Menu for child' }).focus()
    t.expectThat.absent(await resolve(t, 'child'), 'child conversations remain outside the archive action')
    await opener(t).focus()
    t.expectThat.absent(await resolve(t, 'another'), 'the action does not take an archived id from a different row')
    const item = await resolve(t, 'archived')
    t.expectThat.equal(item?.danger === true && item.label.length > 0, true, 'the native archived-only row offers the localized destructive action')
    await setNativeView(t, 'workspace', 'show')
    t.expectThat.absent(await resolve(t, 'archived'), 'the mixed view does not expose deletion')
  })

  test('selection rechecks the captured row, view and membership before posting', async t => {
    const posts = []
    await t.page.route('**/session-delete', async route => {
      posts.push(route.request().postDataJSON())
      await route.fulfill({ json: { ok: true } })
    })
    await setupArchiveMenu(t)
    await mountNativeSections(t)
    await t.page.evaluate(() => window.__archiveMenu.addRows())
    await setNativeView(t, 'flat', 'only')
    await opener(t).focus()
    await resolve(t, 'archived')
    await t.page.evaluate(() => window.__archiveMenu.archived([]))
    await select(t)

    await t.page.evaluate(() => window.__archiveMenu.archived(['archived']))
    await resolve(t, 'archived')
    await setNativeView(t, 'flat', 'show')
    await select(t)

    await setNativeView(t, 'flat', 'only')
    await resolve(t, 'archived')
    await opener(t).evaluate(button => { button.parentElement.inert = true })
    await select(t)
    await t.settle()
    t.expectThat.equal(posts, [], 'stale selections issue no deletion request')

    await t.page.getByText('Menu for archived', { exact: true }).evaluate(button => { button.parentElement.inert = false })
    await opener(t).focus()
    await resolve(t, 'archived')
    await t.page.getByRole('button', { name: 'Outside sidebar' }).focus()
    const request = t.page.waitForRequest('**/session-delete')
    await select(t)
    t.expectThat.equal((await request).postDataJSON(), { sessionId: 'archived' }, 'selection deletes only the captured archived conversation after menu focus moves')

    await t.prefs({ workspaceView: false })
    t.expectThat.equal(await t.page.evaluate(() => window.__archiveMenu.hasProvider()), false, 'disabling the workspace view extension withdraws the action')
  })
})
