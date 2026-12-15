/**
 * @capability chat-follow
 * @features chat-history
 * @risk The next title paints above an empty transcript, or an old switch claims a later click.
 */
import { FRAME_PARTS, PAGE_PARTS } from '@dsh-claude-style/engine/parts-table'
import { partClass } from '../../fixtures/parts.mjs'
import { spec } from '../../fixtures/behaviour.mjs'
import { CONVERSATION_SESSION_ATTRIBUTE, FLOW_KIND_ATTRIBUTE, FOLLOWING_TAIL_ATTRIBUTE, PHASE_ATTRIBUTE, SESSION_ROW_KEY_ATTRIBUTE, USER_ROW_KIND } from '@dsh-claude-style/contracts/dom'

export default spec({ page: 'chat-follow' }, ({ test }) => {
  test('sidebar navigation keeps the last complete panel until the new transcript arrives', async t => {
    const page = t.page
    const supported = await page.evaluate(() => typeof Element.prototype.startViewTransition === 'function' && 'waitUntil' in ViewTransition.prototype)
    await page.evaluate(({ flow, scroll, centerClass, root, session, phase, key, sidebar, kind, user }) => {
      const column = document.querySelector(flow)
      const scroller = column.closest(scroll)
      const owner = scroller.closest(`[${session}]`) ?? scroller
      const center = document.createElement('div')
      center.className = centerClass
      center.setAttribute(phase, 'active')
      center.style.cssText = 'position:fixed;inset:80px 0 0;background:white'
      const frame = document.createElement('div')
      ;(document.querySelector(root) ?? document.body).append(frame)
      frame.append(center)
      center.append(owner)
      owner.setAttribute(session, 'first')
      const message = document.createElement('div')
      message.setAttribute(kind, user)
      message.textContent = 'Existing conversation'
      column.replaceChildren(message)
      const list = document.createElement('div')
      for (const [name, value] of sidebar) list.setAttribute(name, value)
      list.style.cssText = 'position:fixed;top:0;left:0;z-index:9'
      const row = document.createElement('div')
      row.setAttribute(key, 'session:second')
      row.setAttribute('role', 'treeitem')
      row.textContent = 'Open next conversation'
      window.firstLayout = new Promise(resolve => {
        row.onclick = () => {
          row.setAttribute('aria-selected', 'true')
          owner.setAttribute(session, 'second')
          column.textContent = 'Loading history'
          // The old panel must still cover the first layout of the loading state.
          requestAnimationFrame(() => resolve(Boolean(center.activeViewTransition)))
        }
      })
      list.append(row)
      document.body.append(list)
    }, { flow: t.host('chat.flow'), scroll: t.host('chat.scroller'), centerClass: partClass(FRAME_PARTS, 'center-column'), root: t.host('shell.root-slot'),
      session: CONVERSATION_SESSION_ATTRIBUTE, phase: PHASE_ATTRIBUTE, key: SESSION_ROW_KEY_ATTRIBUTE, sidebar: t.host.attributes('shell.sidebar-slot'),
      kind: FLOW_KIND_ATTRIBUTE, user: USER_ROW_KIND })
    await t.settle()
    const row = page.getByText('Open next conversation', { exact: true })
    await row.click()
    await page.waitForSelector('[role="treeitem"][aria-selected="true"]')
    t.expectThat.equal(await page.evaluate(() => window.firstLayout), supported, 'keep the complete panel on browsers with scoped capture')
    const covered = await page.evaluate(async ({ flow, kind, user, follow, scroll, phase, fenceClass }) => {
      const column = document.querySelector(flow)
      const scroller = column.closest(scroll)
      const next = document.createElement('div')
      next.setAttribute(kind, user)
      next.style.height = `${scroller.clientHeight * 2}px`
      next.textContent = 'New conversation contents'
      column.parentElement.setAttribute(follow, '')
      const fence = document.createElement('div')
      fence.className = fenceClass
      const code = document.createElement('code')
      code.textContent = 'const x = 1'
      fence.appendChild(document.createElement('pre')).append(code)
      column.replaceChildren(next, fence)
      // The host can restore the reading position after the hint deadline.
      const restore = performance.now() + 250
      while (performance.now() < restore) await new Promise(resolve => requestAnimationFrame(resolve))
      const held = Boolean(column.closest(`[${phase}]`).activeViewTransition)
      scroller.scrollTop = scroller.scrollHeight
      // Code receives token spans only once the restored viewport reaches it.
      while (!column.checkVisibility({ opacityProperty: true })) {
        if (performance.now() > restore + 5000) throw new Error('column did not reach the saved position')
        await new Promise(resolve => requestAnimationFrame(resolve))
      }
      const beforeTokens = Boolean(column.closest(`[${phase}]`).activeViewTransition)
      const token = document.createElement('span')
      token.textContent = code.textContent
      code.replaceChildren(token)
      return { held, beforeTokens }
    }, { flow: t.host('chat.flow'), kind: FLOW_KIND_ATTRIBUTE, user: USER_ROW_KIND, follow: FOLLOWING_TAIL_ATTRIBUTE,
      scroll: t.host('chat.scroller'), phase: PHASE_ATTRIBUTE, fenceClass: partClass(PAGE_PARTS, 'fence-seat') })
    t.expectThat.equal(covered.held, supported, 'the loading deadline never exposes a pending scroll restoration')
    t.expectThat.equal(covered.beforeTokens, supported, 'the viewport can color the code before the panel appears')
    await page.waitForFunction(({ flow, phase }) => {
      const column = document.querySelector(flow)
      return column.checkVisibility({ opacityProperty: true }) && !column.closest(`[${phase}]`).activeViewTransition
    }, { flow: t.host('chat.flow'), phase: PHASE_ATTRIBUTE })

    // A keyboard switch has no retained image. A mouse choice made while its
    // hint is pending must go straight through, never capture that empty panel.
    await row.evaluate((item, { flow, session }) => {
      item.tabIndex = 0
      item.onkeydown = () => {
        const column = document.querySelector(flow)
        column.closest(`[${session}]`).setAttribute(session, 'keyboard')
        column.textContent = 'Loading history'
      }
      item.onclick = event => { item.textContent = event.isTrusted ? 'Opened directly' : 'Deferred' }
    }, { flow: t.host('chat.flow'), session: CONVERSATION_SESSION_ATTRIBUTE })
    await row.press('Enter')
    await row.click()
    await page.getByText('Opened directly', { exact: true }).waitFor({ timeout: 3000 })
  })
})
