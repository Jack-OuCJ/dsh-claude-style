/**
 * @capability process-motion
 * @features process-motion,process-column
 * @risk A live command looks finished in either layout, past or short calls flash, reduced motion leaves the glyph moving, or background calls compete with the main call.
 */
import { CONVERSATION_PARTS } from '@dsh-claude-style/engine/parts-table'
import { spec } from '../../fixtures/behaviour.mjs'
import { partClass } from '../../fixtures/parts.mjs'

const command = (index) => `[data-test-command="${index}"]`
const iconId = 'dsw-icon-api-outline-regular'
const timeout = { timeout: 5000 }

/** Mount host output at the composer stand-in boundary (D92). */
async function mountCommands(t, states, processRows = 'flat') {
  await t.prefs({ chatAnimations: true, motion: 'full', processRows })
  const { host, surface } = t
  const copySelector = surface('chat.process-icon')
  const iconAttribute = host('chat.icon')
  await t.page.evaluate(({ m, states, iconId }) => {
    const make = (tag, pairs = []) => {
      const node = document.createElement(tag)
      for (const [key, value] of pairs) node.setAttribute(key, value)
      return node
    }
    const group = make('div', m.group)
    const body = make('div', m.body)
    const content = make('div', m.content)
    body.append(content)
    group.append(body)

    // Supply the host's leading geometry with its original specificity so the built column layout can override it.
    const styles = make('style')
    styles.textContent = `
      .${m.rowClass} { display:flex; align-items:center; position:relative; overflow:hidden; height:24px }
      .${m.leadingClass} { position:relative; display:inline-flex; flex:none; align-items:center; justify-content:center; width:16px; height:16px; margin-right:6px }
      .${m.leadingClass} svg { width:14px; height:14px }
    `
    document.head.append(styles)

    // The host sprite (ui-primitives/icons/artwork.ts) is shared by live and historical uses.
    const sprite = make('div')
    const chevron = 'dsw-icon-chevron-down-outline-regular'
    sprite.innerHTML = `<svg width="0" height="0" aria-hidden="true" style="position:absolute">
      <symbol id="${iconId}" viewBox="0 0 16 16" fill="none" stroke-width="1">
        <path vector-effect="non-scaling-stroke" d="M2 3L7 8L2 13" stroke="currentColor"/>
        <path vector-effect="non-scaling-stroke" d="M9 13H14" stroke="currentColor"/>
      </symbol>
      <symbol id="${chevron}" viewBox="1 1 14 14" fill="none" stroke-width="1">
        <path vector-effect="non-scaling-stroke" d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6" stroke="currentColor"/>
      </symbol>
    </svg>`
    document.body.append(sprite.firstElementChild)

    states.forEach((state, index) => {
      const item = make('div', [[m.kind, m.toolKind]])
      const card = make('div', [[m.variant, 'bash'], [m.phase, state === 'quick' ? m.running : state]])
      card.dataset.testCommand = String(index)
      const root = make('div')
      const header = make('div', m.header)
      const row = make('div', [...m.disclosure, ...m.expandable, ['role', 'button'], ['tabindex', '0'], ['aria-expanded', 'false'], ['class', m.rowClass]])
      const leading = make('span', [['class', m.leadingClass]])
      leading.innerHTML = `<span><svg width="14" height="14" ${m.icon}="${iconId}" aria-hidden="true"><use href="#${iconId}"/></svg></span>
        <svg width="14" height="14" ${m.icon}="${chevron}" aria-hidden="true" style="position:absolute;opacity:0"><use href="#${chevron}"/></svg>`
      const words = make('span')
      words.textContent = `Run command · echo ${index}`
      row.append(leading, words)
      header.append(row)
      root.append(header)
      card.append(root)
      item.append(card)
      content.append(item)

      // Observe insertions so a brief flash cannot pass a final absence check.
      const firstMotion = new MutationObserver((records) => {
        if (!records.some(({ addedNodes }) => [...addedNodes].some((node) =>
          node instanceof Element && (node.matches(m.copy) || node.querySelector(m.copy))))) return
        card.dataset.testMotionStart = String(performance.now() - insertedAt)
        firstMotion.disconnect()
      })
      firstMotion.observe(leading, { childList: true, subtree: true })
      if (state === 'quick') setTimeout(() => card.setAttribute(m.phase, 'ok'), 60)
    })
    const insertedAt = performance.now()
    document.querySelector(m.scroller).prepend(group)
  }, {
    states,
    iconId,
    m: {
      scroller: host('chat.scroller'),
      group: host.attributes('process.group'),
      body: host.attributes('process.body'),
      content: host.attributes('process.content'),
      kind: host('chat.user-row'),
      toolKind: host('chat.tool-call-kind'),
      variant: host('chat.row-variant'),
      phase: host('chat.phase'),
      running: host('chat.think-running'),
      icon: iconAttribute,
      header: host.attributes('fold.disclosure-header'),
      disclosure: host.attributes('fold.disclosure'),
      expandable: host.attributes('fold.expandable'),
      rowClass: partClass(CONVERSATION_PARTS, 'row'),
      leadingClass: partClass(CONVERSATION_PARTS, 'row-leading'),
      copy: copySelector,
    },
  })
  const leading = (index) => `${command(index)} ${host('fold.disclosure')} > :first-child`
  return {
    copy: (index) => `${leading(index)} ${copySelector}`,
    native: (index) => `${leading(index)} svg[${iconAttribute}="${iconId}"]`,
  }
}

/** Read the painted path properties across real frames (D92). */
function commandInk([selector, previous]) {
  const svg = document.querySelector(selector)
  const [prompt, cursor] = svg?.querySelectorAll('path') ?? []
  if (!cursor?.getAnimations().some((animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations === Infinity)) return null
  const ink = (path) => ['opacity', 'stroke-dasharray', 'stroke-dashoffset', 'transform', 'd'].map((property) => getComputedStyle(path).getPropertyValue(property)).join('|')
  const next = { prompt: ink(prompt), cursor: ink(cursor) }
  return next.cursor !== previous ? next : null
}

export default spec({ page: 'composer' }, ({ test }) => {
  for (const layout of ['flat', 'column']) {
    test(`the command cursor animates while the prompt stays fixed in the ${layout} layout`, async (t) => {
      const { copy } = await mountCommands(t, [t.host('chat.think-running')], layout)
      const selector = copy(0)
      const before = await (await t.page.waitForFunction(commandInk, [selector], timeout)).jsonValue()
      const after = await (await t.page.waitForFunction(commandInk, [selector, before.cursor], timeout)).jsonValue()
      const start = Number(await t.read.attribute(command(0), 'data-test-motion-start'))
      t.expectThat.equal(start >= 180, true, `the glyph waits through the 180 ms start gate (${start} ms)`)
      t.expectThat.visible(await t.read.box(selector), 'the changing glyph is painted in the leading slot')
      t.expectThat.equal(after.prompt, before.prompt, 'the command prompt stays fixed as the cursor changes')
    }, { frames: true })
  }

  test('past and fast commands stay static, and reduced motion and completion restore the native glyph', async (t) => {
    const { copy, native } = await mountCommands(t, ['ok', 'quick', t.host('chat.think-running')])
    const live = copy(2)
    const clone = t.page.locator(live)
    await t.page.waitForFunction(commandInk, [live], timeout)
    for (const index of [0, 1]) {
      t.expectThat.absent(await t.read.attribute(command(index), 'data-test-motion-start'), 'the command never acquired a motion copy')
      t.expectThat.visible(await t.read.box(native(index)), 'the static command keeps its native glyph')
    }

    const expectRestored = async (glyph) => {
      await clone.waitFor({ state: 'detached', ...timeout })
      t.expectThat.absent(await glyph.evaluate((node) => node.getAnimations({ subtree: true }).length), 'the removed copy has no remaining animations')
      t.expectThat.visible(await t.read.box(native(2)), 'the native glyph is painted again')
      await glyph.dispose()
    }
    const reducedGlyph = await clone.elementHandle(timeout)
    await t.prefs({ motion: 'reduced' })
    await expectRestored(reducedGlyph)
    await t.prefs({ motion: 'full' })
    await t.page.waitForFunction(commandInk, [live], timeout)
    const completedGlyph = await clone.elementHandle(timeout)
    await completedGlyph.evaluate((node, [selector, phase]) => {
      const card = node.closest(selector)
      const observer = new MutationObserver(() => {
        if (node.isConnected) return
        observer.disconnect()
        card.dataset.testMotionTail = String(performance.now() - started)
      })
      observer.observe(card, { childList: true, subtree: true })
      const started = performance.now()
      card.setAttribute(phase, 'ok')
    }, [command(2), t.host('chat.phase')])
    await expectRestored(completedGlyph)
    const tail = Math.round(Number(await t.read.attribute(command(2), 'data-test-motion-tail')))
    t.expectThat.equal(tail >= 200, true, `completion keeps the 200 ms return to the native pose (${tail} ms)`)
  }, { frames: true })

  test('a later command staggers its cursor from the current stroke of the first command', async (t) => {
    const running = t.host('chat.think-running')
    const { copy } = await mountCommands(t, [running, 'preparing'])
    await t.page.waitForFunction(commandInk, [copy(0)], timeout)
    await t.page.evaluate(([first, card, phase, running]) => {
      const primary = document.querySelector(first).lastElementChild.getAnimations()[0]
      primary.currentTime = primary.effect.getComputedTiming().duration * 0.15
      document.querySelector(card).setAttribute(phase, running)
    }, [copy(0), command(1), t.host('chat.phase'), running])
    await t.page.waitForFunction(commandInk, [copy(1)], timeout)
    const spacing = await t.page.evaluate(([first, second]) => {
      const progress = selector => document.querySelector(selector).lastElementChild.getAnimations()[0].effect.getComputedTiming().progress
      return (progress(second) - progress(first) + 1) % 1
    }, [copy(0), copy(1)])
    t.expectThat.equal(Math.round(spacing * 3), 1, 'the second cursor starts a third of a cycle ahead of the first')
  }, { frames: true })

  test('only the earliest of four parallel commands plays the path animation', async (t) => {
    const running = t.host('chat.think-running')
    const { copy } = await mountCommands(t, ['preparing', 'preparing', 'preparing', running])
    await t.page.locator(copy(3)).waitFor(timeout)
    await t.page.evaluate(([selectors, phase, running]) => {
      for (const selector of selectors) document.querySelector(selector).setAttribute(phase, running)
    }, [[0, 1, 2].map(command), t.host('chat.phase'), running])
    const seats = await (await t.page.waitForFunction((selectors) => {
      const effects = selectors.map((selector) => {
        const svg = document.querySelector(selector)
        return [...new Set((svg?.getAnimations({ subtree: true }) ?? [])
          .filter((animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations === Infinity)
          .map((animation) => animation.effect.target.localName))].sort()
      })
      return effects.every((targets) => targets.length > 0) ? effects : null
    }, [0, 1, 2, 3].map(copy), timeout)).jsonValue()
    t.expectThat.equal(seats, [['svg'], ['svg'], ['svg'], ['path']], 'followers breathe only on their SVG; the earliest command animates a path')
  })
})
