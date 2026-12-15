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
  async function mountSidebar(t) {
    const page = t.page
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
      row.onpointerdown = () => {
        const capture = center.activeViewTransition
        window.prepared = capture ? capture.updateCallbackDone.then(() => true) : false
      }
      row.addEventListener('click', event => { window.direct = event.isTrusted })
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
    return page.getByText('Open next conversation', { exact: true })
  }

  async function waitForPanel(t) {
    await t.page.waitForFunction(({ flow, phase }) => {
      const column = document.querySelector(flow)
      return column.checkVisibility({ opacityProperty: true }) && !column.closest(`[${phase}]`).activeViewTransition
    }, { flow: t.host('chat.flow'), phase: PHASE_ATTRIBUTE }, { timeout: 5000 })
  }

  const hasCapture = page => page.evaluate(() => typeof Element.prototype.startViewTransition === 'function' && 'waitUntil' in ViewTransition.prototype)

  test('a mouse press prepares the old panel but only a completed click opens history', async t => {
    const page = t.page
    const row = await mountSidebar(t)
    const supported = await hasCapture(page)
    await row.hover()
    await page.mouse.down()
    const prepared = await page.evaluate(() => window.prepared)
    await page.mouse.move(0, 100)
    await page.mouse.up()
    await waitForPanel(t)
    t.expectThat.equal(prepared, supported, 'a cold press overlaps scoped capture with the gesture')
    t.expectThat.equal(await row.getAttribute('aria-selected'), null, 'a cancelled press never opens the row')
    await row.hover()
    await page.mouse.down()
    await page.evaluate(() => window.prepared)
    await page.mouse.up()
    await page.waitForSelector('[role="treeitem"][aria-selected="true"]')
    t.expectThat.equal(await page.evaluate(() => window.direct), true, 'a prepared image lets the trusted click reach the host directly')
    t.expectThat.equal(await page.evaluate(() => window.firstLayout), supported, 'the snapshot covers the loading commit')
  })

  test('the host takes over a passive follow before the pointer can leave', async t => {
    const page = t.page
    await page.evaluate(() => {
      const get = window.__ctx.get
      const sessions = window.__dshSmokeHost.emptySessions()
      const second = { id: 'second', retainedBy: { sessionPreload: 1 } }
      sessions.list.getSnapshot = () => ({ ids: ['second'], byId: { second }, projectionsBySession: {} })
      window.__ctx.get = name => name === 'sessions' ? sessions : get(name)
    })
    const row = await mountSidebar(t)
    await waitForPanel(t)
    await row.click()
    await page.mouse.move(0, 100)
    await page.evaluate(() => window.firstLayout)
    t.expectThat.equal(await page.evaluate(() => window.prepared), false, 'a preload never queues the click behind image capture')
    t.expectThat.equal(await page.evaluate(() => window.direct), true, 'an in-flight preload gets the trusted click without replay')
  })

  test('a retained transcript receives the original click and is visible on its first layout', async t => {
    const page = t.page
    await page.evaluate(() => {
      const get = window.__ctx.get
      const first = { session: { getSnapshot: () => ({ openState: 'open' }) } }
      const sessions = window.__dshSmokeHost.emptySessions(id => id === 'first' ? first : undefined)
      sessions.list.getSnapshot = () => ({ ids: ['first'], byId: { first: { id: 'first', retainedBy: { conversationView: 1, recentViews: 1 } } }, projectionsBySession: {} })
      window.__ctx.get = name => name === 'sessions' ? sessions : get(name)
    })
    const row = await mountSidebar(t)
    const flow = t.host('chat.flow')
    const visible = () => page.waitForFunction(selector => document.querySelector(selector).checkVisibility({ opacityProperty: true }), flow)
    await visible()
    await row.evaluate((item, { flow, session, key }) => {
      const column = document.querySelector(flow)
      const owner = column.closest(`[${session}]`)
      const other = owner.cloneNode(true)
      other.setAttribute(session, 'second')
      owner.replaceWith(other)
      item.setAttribute(key, 'session:first')
      window.returned = new Promise(resolve => {
        item.onclick = event => {
          other.replaceWith(owner)
          requestAnimationFrame(() => resolve({ direct: event.isTrusted, visible: column.checkVisibility({ opacityProperty: true }) }))
        }
      })
    }, { flow, session: CONVERSATION_SESSION_ATTRIBUTE, key: SESSION_ROW_KEY_ATTRIBUTE })
    await visible()
    await row.click()
    t.expectThat.equal(await page.evaluate(() => window.prepared), false, 'a retained panel skips capture on press')
    t.expectThat.equal(await page.evaluate(() => window.returned), { direct: true, visible: true }, 'a restored panel needs neither a captured click nor a hidden layout')
  })

  test('a missing tail pin cannot leave the new panel hidden indefinitely', async t => {
    const row = await mountSidebar(t)
    await row.click()
    await t.page.evaluate(() => window.firstLayout)
    const flow = t.host('chat.flow')
    await t.page.evaluate(({ flow, follow, scroll, kind, user }) => {
      const column = document.querySelector(flow)
      column.parentElement.setAttribute(follow, '')
      const message = document.createElement('div')
      message.setAttribute(kind, user)
      message.style.height = `${column.closest(scroll).clientHeight * 3}px`
      message.textContent = 'Available history'
      column.replaceChildren(message)
    }, { flow, follow: FOLLOWING_TAIL_ATTRIBUTE, scroll: t.host('chat.scroller'), kind: FLOW_KIND_ATTRIBUTE, user: USER_ROW_KIND })
    await waitForPanel(t)
    t.expectThat.equal(await t.page.locator(flow).first().innerText(), 'Available history', 'a failed scroll restoration relinquishes the panel')
  })

  test('sidebar navigation keeps the last complete panel until the new transcript arrives', async t => {
    const page = t.page
    const supported = await hasCapture(page)
    const row = await mountSidebar(t)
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
    await waitForPanel(t)

    // A keyboard switch has no retained image. Keep the host hint visible,
    // and let a mouse choice go straight through while it is pending.
    await row.evaluate((item, { flow, session }) => {
      item.tabIndex = 0
      window.hintFrame = new Promise(resolve => {
        item.onkeydown = () => {
          const column = document.querySelector(flow)
          column.closest(`[${session}]`).setAttribute(session, 'keyboard')
          column.textContent = 'Loading history'
          requestAnimationFrame(() => resolve(column.checkVisibility({ opacityProperty: true })))
        }
      })
      item.onclick = event => { item.textContent = event.isTrusted ? 'Opened directly' : 'Deferred' }
    }, { flow: t.host('chat.flow'), session: CONVERSATION_SESSION_ATTRIBUTE })
    await row.press('Enter')
    t.expectThat.equal(await page.evaluate(() => window.hintFrame), true, 'a keyboard open has no snapshot to cover the hint')
    await row.click()
    await page.getByText('Opened directly', { exact: true }).waitFor({ timeout: 3000 })
  })
})
