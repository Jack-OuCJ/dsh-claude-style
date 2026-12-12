/**
 * @capability view-tabs
 * @features view-tabs
 * @risk The single-slot header draws the tabs on a second row or leaves a gap for More views when right alignment is on.
 */
import { HEADER_PARTS } from '@dsh-claude-style/engine/parts-table'
import { spec, host, surface } from '../../fixtures/behaviour.mjs'
import { partClass } from '../../fixtures/parts.mjs'

const HEADER = host.attributes('shell.header-slot')
const SESSION_HEADER = host.attributes('header.session-slot')
const TABS = host.attributes('header.conversation-tabs')
const CONTENT = host.attributes('chat.content')
const STRIP = surface.attribute('view-tabs.strip')
const PLATFORM = host('shell.platform')
const PARTS = Object.fromEntries([
  'conversation-header', 'header-leading', 'title-row', 'title-cluster',
  'header-title', 'header-actions', 'header-utilities', 'header-corner',
  'view-tabs', 'view-tabs-list', 'view-tab', 'view-tabs-more', 'view-tabs-more-anchor',
].map((part) => [part, partClass(HEADER_PARTS, part)]))

function switchSession(t, width, platformName = 'darwin') {
  return t.page.evaluate(async ([header, sessionHeader, tabs, content, stripMark, platform, parts, width, platformName]) => {
    const settle = () => window.__dshSmokeProbe.settle()
    const root = document.documentElement
    const oldPlatform = root.getAttribute(platform)
    if (platformName === null) root.removeAttribute(platform)
    else root.setAttribute(platform, platformName)
    const element = (tag, part, label) => {
      const node = document.createElement(tag)
      node.className = parts[part]
      if (label !== undefined) node.textContent = label
      return node
    }
    // ConversationHeader renders the leading seat, title row and tab strip
    // as siblings. These are the host's grid, flex and sizing rules for them.
    const style = document.createElement('style')
    style.textContent = `
      .${parts['conversation-header']} {
        display: grid; grid-template-columns: auto minmax(0, 1fr); box-sizing: border-box;
        min-height: 76px; padding: 10px 28px 0 20px; border-bottom: 0.5px solid;
      }
      .${parts['header-leading']} { grid-column: 1; grid-row: 1; }
      .${parts['title-row']} {
        grid-column: 2; display: flex; align-items: center; min-height: 30px; container-type: inline-size;
      }
      .${parts['title-cluster']} { display: flex; flex: 1; gap: 10px; min-width: 0; }
      .${parts['header-title']} { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
      .${parts['header-actions']} { flex: none; }
      .${parts['header-utilities']}, .${parts['header-corner']} { display: flex; flex: none; gap: 8px; }
      .${parts['header-utilities']} button, .${parts['header-corner']} button { width: 28px; height: 28px; }
      .${parts['header-utilities']} { margin-left: 20px; }
      .${parts['header-corner']} { margin: 0 -16px 0 8px; }
      .${parts['view-tabs']} {
        grid-column: 1 / -1; position: relative; display: flex; width: 100%; min-width: 0;
        box-sizing: border-box; flex-wrap: wrap; margin-top: 10px; padding-left: 8px;
      }
      .${parts['view-tabs-list']} { display: flex; min-height: 25px; }
    `
    document.head.append(style)
    const applyAttributes = (node, attributes) => {
      for (const [name, value] of attributes) node.setAttribute(name, value)
    }
    const build = (title) => {
      const session = document.createElement('div')
      session.style.width = width + 'px'
      const slot = document.createElement('div')
      applyAttributes(slot, header)
      const top = element('header', 'conversation-header')
      const titleRow = element('div', 'title-row')
      const cluster = element('div', 'title-cluster')
      const heading = element('nav', 'header-title', title)
      cluster.append(heading, element('div', 'header-actions', 'Standard'))
      const utilities = element('div', 'header-utilities')
      for (const label of ['Session panel', 'Session actions']) {
        const button = element('button', 'view-tab')
        button.setAttribute('aria-label', label)
        utilities.append(button)
      }
      const corner = element('div', 'header-corner')
      const rightPanel = element('button', 'view-tab')
      rightPanel.setAttribute('aria-label', 'Sidebar')
      corner.append(rightPanel)
      titleRow.append(cluster, utilities, corner)
      const row = element('div', 'view-tabs')
      const list = element('div', 'view-tabs-list')
      applyAttributes(list, tabs)
      list.setAttribute('role', 'tablist')
      // On Web read the settled two-view strip. The Mac cases exercise the
      // extra preferred tab the host can render before its first observation.
      const labels = platformName === null ? ['Chat', 'Trajectory'] : ['Chat', 'Trajectory', 'Context']
      for (const [index, label] of labels.entries()) {
        const tab = element('button', 'view-tab', label)
        tab.setAttribute('role', 'tab')
        tab.setAttribute('aria-selected', String(index === 0))
        list.append(tab)
      }
      const more = element('span', 'view-tabs-more-anchor')
      const trigger = element('button', 'view-tabs-more', '…')
      trigger.setAttribute('aria-label', 'More views')
      trigger.style.cssText = 'width:28px;height:28px;padding:0'
      more.append(trigger)
      row.append(list, more)
      const seat = document.createElement('div')
      applyAttributes(seat, sessionHeader)
      seat.style.display = 'contents'
      seat.append(titleRow, row)
      top.append(element('div', 'header-leading'), seat)
      slot.append(top)
      const body = document.createElement('div')
      applyAttributes(body, content)
      body.style.height = '72px'
      session.append(slot, body)
      return { session, top, row, list, more, heading, titleRow, utilities, corner, body }
    }
    const previous = build('Compile and load the plugin')
    document.body.prepend(previous.session)
    await settle()

    const next = build('Codex OAuth sign-in across multiple profiles and workspaces')
    const read = () => {
      const strip = next.row.getBoundingClientRect()
      const titleRow = next.titleRow.getBoundingClientRect()
      const heading = next.heading.getBoundingClientRect()
      const headerBox = next.top.getBoundingClientRect()
      const visibleTabs = [...next.list.children].filter(tab => tab.getBoundingClientRect().width > 0)
      const boxes = [...visibleTabs, next.utilities, next.corner].map(element => element.getBoundingClientRect())
      const centres = boxes.map(box => (box.top + box.bottom) / 2)
      return {
        marked: next.row.hasAttribute(stripMark),
        bodyTop: next.body.getBoundingClientRect().top - headerBox.top,
        tabsTop: strip.top - titleRow.top,
        inline: Math.max(...centres) - Math.min(...centres) <= 1,
        inOrder: boxes.every((box, index) => index === 0 || boxes[index - 1].right <= box.left) && boxes.at(-1).right <= headerBox.right,
        moreCollapsed: !next.more.checkVisibility() && next.list.getBoundingClientRect().right === strip.right,
        stripClearsEnd: strip.right <= headerBox.right,
        clearsTitle: visibleTabs[0]?.getBoundingClientRect().left >= heading.right,
        titleTruncated: heading.width > 0 && next.heading.scrollWidth > next.heading.clientWidth,
        visibleTabs: visibleTabs.map(tab => tab.textContent),
        // ConversationSessionHeader counts the views it can pin from this box.
        nativeViewBudget: Math.max(1, Math.floor((Math.round(strip.width) - 48) / 120)),
      }
    }
    // D40: no box reads are needed in the before-paint mutation callback.
    let boxReads = 0
    const originalRect = Element.prototype.getBoundingClientRect
    // cost: D40 — count synchronous box reads during the mounting batch.
    Element.prototype.getBoundingClientRect = function () {
      boxReads += 1
      return originalRect.call(this)
    }
    try {
      // A commit in a frame can paint before the next scheduler pass.
      const { painted, inBatchCallback } = await new Promise((resolve) => requestAnimationFrame(() => {
        previous.session.replaceWith(next.session)
        const transcript = document.createElement('div')
        next.body.append(transcript)
        for (let index = 0; index < 1500; index++) {
          const line = document.createElement('div')
          line.append(document.createElement('span'), document.createElement('span'), document.createElement('span'))
          transcript.append(line)
        }
        const atMount = boxReads
        queueMicrotask(() => queueMicrotask(() => {
          const inBatchCallback = boxReads - atMount
          resolve({ painted: read(), inBatchCallback })
        }))
      }))
      await settle()
      return { painted, settled: read(), inBatchCallback }
    } finally {
      // cost: D40 — restore geometry reads after the sample.
      Element.prototype.getBoundingClientRect = originalRect
      next.session.remove()
      style.remove()
      if (oldPlatform === null) root.removeAttribute(platform)
      else root.setAttribute(platform, oldPlatform)
    }
  }, [HEADER, SESSION_HEADER, TABS, CONTENT, STRIP, PLATFORM, PARTS, width, platformName])
}

export default spec({ page: 'view-tabs', bands: ['wide'] }, ({ test }) => {
  test('a wide Mac header puts its tabs beside the title on the first frame', async (t) => {
    const { painted, settled, inBatchCallback } = await switchSession(t, 960)
    t.expectThat.equal(painted.marked && painted.inline && painted.inOrder, true, 'the first frame places the tabs, utilities, and corner in order on one row')
    t.expectThat.equal(painted.moreCollapsed && settled.moreCollapsed, true, 'More views takes no space from the first frame')
    t.expectThat.equal(Math.abs(painted.bodyTop - settled.bodyTop) <= 1, true, 'the conversation body keeps its first-frame top edge')
    t.expectThat.equal(painted.tabsTop, settled.tabsTop, 'the tabs keep their first-frame row')
    t.expectThat.equal(inBatchCallback, 0, 'the mounting batch reads no boxes')
  })

  test('a narrow Mac header keeps both primary views on the title row from the first frame', async (t) => {
    const { painted, settled } = await switchSession(t, 400)
    t.expectThat.equal(painted.marked && painted.inline && painted.inOrder, true, 'the tabs stay beside the title without covering the tools')
    t.expectThat.equal(painted.titleTruncated && painted.clearsTitle, true, 'the title truncates before it reaches the tabs')
    t.expectThat.equal(painted.visibleTabs, ['Chat', 'Trajectory'], 'only the two primary views paint beside the title')
    t.expectThat.equal(settled.nativeViewBudget, 2, 'the host retains enough width for both primary tabs')
    t.expectThat.equal(Math.abs(painted.bodyTop - settled.bodyTop) <= 1, true, 'the conversation body keeps its first-frame top edge')
    t.expectThat.equal(painted.tabsTop, settled.tabsTop, 'the tabs keep their first-frame row')
  })

  test('a narrow Web header keeps space for both native tabs without covering the tools', async (t) => {
    const { settled } = await switchSession(t, 350, null)
    t.expectThat.equal(settled.nativeViewBudget, 2, 'the native observer can still keep Chat and Trajectory')
    t.expectThat.equal(settled.inline && settled.inOrder, true, 'the tabs, utilities, and corner share the row in order')
    t.expectThat.equal(settled.moreCollapsed, true, 'the aligned header leaves no gap for More views')
  })

  test('a Web header that cannot fit its tools and tabs together still keeps both tabs', async (t) => {
    const { settled } = await switchSession(t, 260, null)
    t.expectThat.equal(settled.inline, false, 'the native row avoids overlapping the tools when it cannot fit')
    t.expectThat.equal(settled.nativeViewBudget, 2, 'falling back keeps the same native tab budget')
    t.expectThat.equal(settled.stripClearsEnd && settled.moreCollapsed, true, 'the extra measuring width extends away from the trailing edge')
  })
})
