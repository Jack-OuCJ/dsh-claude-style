/**
 * @capability process-motion
 * @features process-motion,process-column
 * @risk The latest tool looks finished while a turn is working, several icons move at once, or an ended turn or another session replays tool motion.
 */
import { CONVERSATION_PARTS } from '@dsh-claude-style/engine/parts-table'
import { spec } from '../../fixtures/behaviour.mjs'
import { partClass } from '../../fixtures/parts.mjs'

const command = (id) => `[data-test-command="${id}"]`
const iconId = 'dsw-icon-api-outline-regular'
const questionId = 'dsw-icon-question-outline-regular'
const timeout = { timeout: 5000 }

/** Supply host transcript output to the real build on the composer stand-in (D92). */
async function mountCommands(t, calls, processRows = 'flat') {
  await t.prefs({ chatAnimations: true, motion: 'full', processRows })
  const { host, surface } = t
  const copySelector = surface('chat.process-icon')
  const iconAttribute = host('chat.icon')
  const fixture = await t.page.evaluateHandle(({ m, calls, iconId }) => {
    const make = (tag, pairs = []) => {
      const node = document.createElement(tag)
      for (const [key, value] of pairs) node.setAttribute(key, value)
      return node
    }

    // Match the host's leading geometry without overriding the built column layout.
    const styles = make('style')
    styles.textContent = `
      .${m.rowClass} { display:flex; align-items:center; position:relative; overflow:hidden; height:24px }
      .${m.leadingClass} { position:relative; display:inline-flex; flex:none; align-items:center; justify-content:center; width:16px; height:16px; margin-right:6px }
      .${m.leadingClass} svg { width:14px; height:14px }
      .${m.leadingClass} > span { display:inline-flex; transition:opacity 100ms ease }
      .${m.leadingClass} > svg[${m.icon}] { position:absolute; opacity:0 }
      .${m.rowClass}:hover .${m.leadingClass} > span { opacity:0 }
      .${m.rowClass}:hover .${m.leadingClass} > svg[${m.icon}] { opacity:1 }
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
      <symbol id="${m.questionId}" viewBox="0 0 16 16" fill="none" stroke="currentColor">
        <path d="M5 6a3 3 0 1 1 4 3L8 10v1M8 12v1"/>
      </symbol>
      <symbol id="${chevron}" viewBox="1 1 14 14" fill="none" stroke-width="1">
        <path vector-effect="non-scaling-stroke" d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6" stroke="currentColor"/>
      </symbol>
    </svg>`
    document.body.append(sprite.firstElementChild)

    function process(turn, before) {
      const group = make('div', [...m.group, [m.turn, turn], [m.expandedMode, 'true']])
      const body = make('div', m.body)
      const content = make('div', [...m.content, ...m.flow])
      body.append(content)
      group.append(body)
      before.before(group)
      return content
    }
    const cards = new Map()
    function call(content, [id, state, reasoning, button = false], parent = content) {
      const rowAttrs = reasoning ? [[m.kind, m.stepKind], [m.groupPart, m.reasoning]] : [[m.kind, m.toolKind]]
      const item = make('div', parent === content ? rowAttrs : [])
      const card = make('div', [[m.variant, button ? 'others' : 'bash'], ['data-test-command', id]])
      if (button) card.setAttribute(m.tool, 'ask_user_question')
      const glyph = button ? m.questionId : iconId
      if (state !== undefined) card.setAttribute(m.phase, state === 'quick' ? m.running : state)
      const root = make('div')
      const header = make('div', m.header)
      const row = make('div', [...m.disclosure, ...(button ? [] : m.expandable), ['class', m.rowClass]])
      const leading = make(button ? 'button' : 'span', [['class', m.leadingClass]])
      const toggle = button ? leading : row
      if (!button) {
        row.setAttribute('role', 'button')
        row.tabIndex = 0
      }
      toggle.setAttribute('aria-expanded', 'false')
      leading.innerHTML = `<span><svg width="14" height="14" ${m.icon}="${glyph}" aria-hidden="true"><use href="#${glyph}"/></svg></span>
        <svg width="14" height="14" ${m.icon}="${chevron}" aria-hidden="true"><use href="#${chevron}"/></svg>`
      const idle = leading.firstElementChild
      const arrow = leading.lastElementChild
      toggle.onclick = () => {
        const open = toggle.getAttribute('aria-expanded') === 'false'
        toggle.setAttribute('aria-expanded', String(open))
        arrow.setAttribute(m.icon, open ? chevron.replace('down', 'up') : chevron)
        if (open) idle.remove()
        else leading.prepend(idle)
      }
      const words = make('span')
      words.textContent = button ? 'Review answers' : `Run command · ${id}`
      if (button === 'open') toggle.click()
      row.append(leading, words)
      header.append(row)
      root.append(header)
      card.append(root)
      item.append(card)

      // Record even a transient replay, and time removal against the host event.
      const matchesCopy = (node) => node instanceof Element && node.matches(m.copy)
      new MutationObserver((records) => {
        for (const { addedNodes, removedNodes } of records) {
          if ([...addedNodes].some(matchesCopy)) {
            card.dataset.testMotionStarts = String(Number(card.dataset.testMotionStarts ?? 0) + 1)
            card.dataset.testMotionStart = String(performance.now() - insertedAt)
          }
          if ([...removedNodes].some(matchesCopy)) card.dataset.testMotionRemovedAt = String(performance.now())
        }
      }).observe(leading, { childList: true, subtree: true })
      const nested = reasoning ? make('div') : null
      if (nested) item.append(nested)
      cards.set(id, { item, nested })
      const insertedAt = performance.now()
      parent.append(item)
      if (state === 'quick') queueMicrotask(() => card.setAttribute(m.phase, 'ok'))
    }

    const outlet = make('div', m.outlet)
    outlet.style.display = 'contents'
    const phase = make('div', [[m.shellPhase, 'active']])
    const session = make('div', [...m.sessionContent, [m.sessionAttribute, 'motion-session']])
    const scroller = document.querySelector(m.scroller)
    outlet.append(phase)
    phase.append(session)
    scroller.before(outlet)
    session.append(scroller)
    let flow = make('div', m.flow)
    scroller.prepend(flow)
    let status
    let current
    let turn = 0
    const append = (rows) => {
      current ??= process(turn, status)
      for (const row of rows) call(current, row)
    }
    const begin = () => {
      if (status?.isConnected) status.replaceWith(make('div', [...m.tail, [m.turn, turn]]))
      turn += 1
      current = null
      const prompt = make('div', [[m.kind, m.userKind], [m.turn, turn]])
      prompt.textContent = 'Run commands'
      status = make('div', m.status)
      flow.append(prompt, status)
    }
    const pastTail = make('div', [...m.tail, [m.turn, turn]])
    flow.append(pastTail)
    call(process(turn, pastTail), ['past', 'ok'])
    begin()
    append(calls)
    return {
      append,
      begin,
      nest(owner, row) {
        call(current, row, cards.get(owner).nested)
      },
      remove(id) {
        cards.get(id).item.remove()
        cards.delete(id)
      },
      finish(result) {
        if (result === 'completed') {
          status.setAttribute(m.holding, '')
        } else {
          const terminal = make('div', [...(result === 'failed' ? m.error : m.tail), [m.turn, turn]])
          status.replaceWith(terminal)
        }
      },
      switchSession() {
        session.setAttribute(m.sessionAttribute, 'other-motion-session')
        const next = make('div', m.flow)
        flow.replaceWith(next)
        flow = next
        turn = 0
        begin()
      },
    }
  }, {
    calls,
    iconId,
    m: {
      outlet: host.attributes('chat.main-slot'),
      shellPhase: host('shell.phase'),
      sessionContent: host.attributes('chat.content'),
      sessionAttribute: host('conversation.session-attribute'),
      scroller: host('chat.scroller'),
      flow: host.attributes('chat.flow'),
      group: host.attributes('process.group'),
      expandedMode: host('process.expanded-mode'),
      body: host.attributes('process.body'),
      content: host.attributes('process.content'),
      status: host.attributes('chat.running'),
      holding: host('chat.running-holding'),
      tail: host.attributes('chat.turn-tail'),
      error: host.attributes('chat.turn-error'),
      turn: host('chat.turn-attribute'),
      kind: host('chat.user-row'),
      toolKind: host('chat.tool-call-kind'),
      stepKind: host('chat.assistant-step-kind'),
      groupPart: host('chat.group-part'),
      reasoning: host('chat.group-part-reasoning'),
      userKind: host('chat.user-kind'),
      variant: host('chat.row-variant'),
      tool: host('chat.call-tool-attribute'),
      questionId,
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
  const disclosure = host('fold.disclosure')
  const leading = (id) => `${command(id)} ${disclosure} > :first-child`
  const copy = (id) => `${leading(id)} ${copySelector}`
  return {
    copy,
    native: (id, glyph = iconId) => `${leading(id)} svg[${iconAttribute}="${glyph}"]`,
    copies: copySelector,
    motion: async (id, previous) => (await t.page.waitForFunction(commandInk, [copy(id), previous], timeout)).jsonValue(),
    glyph: (id) => t.page.locator(copy(id)).elementHandle(timeout),
    act: (action, ...args) => fixture.evaluate((scene, { action, args }) => {
      const at = performance.now()
      scene[action](...args)
      return at
    }, { action, args }),
  }
}

/** Read the painted path properties across real frames (D92). */
function commandInk([selector, previous]) {
  const svg = document.querySelector(selector)
  const [prompt, cursor] = svg?.querySelectorAll('path') ?? []
  const loop = cursor?.getAnimations().find((animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations === Infinity)
  if (!loop) return null
  const ink = (path) => ['opacity', 'stroke-dasharray', 'stroke-dashoffset', 'transform', 'd'].map((property) => getComputedStyle(path).getPropertyValue(property)).join('|')
  const next = { prompt: ink(prompt), cursor: ink(cursor), period: loop.effect.getTiming().duration, time: Number(loop.currentTime) }
  return next.cursor !== previous ? next : null
}

async function removed(t, scene, id, glyph, at) {
  await t.page.locator(scene.copy(id)).waitFor({ state: 'detached', ...timeout })
  t.expectThat.absent(await glyph.evaluate((node) => node.getAnimations({ subtree: true }).length), 'the removed copy has no remaining animations')
  t.expectThat.visible(await t.read.box(scene.native(id)), 'the native glyph is painted again')
  if (at !== undefined) {
    const end = Number(await t.read.attribute(command(id), 'data-test-motion-removed-at'))
    const duration = Math.round(end - at)
    t.expectThat.equal(duration >= 200, true, `the previous glyph has 200 ms to return to rest (${duration} ms)`)
  }
  await glyph.dispose()
}

export default spec({ page: 'composer' }, ({ test }) => {
  for (const layout of ['flat', 'column']) {
    test(`the latest command runs its cursor without a tool phase in the ${layout} layout`, async (t) => {
      const scene = await mountCommands(t, [['current']], layout)
      const before = await scene.motion('current')
      const after = await scene.motion('current', before.cursor)
      const start = Number((await t.read.attribute(command('current'), 'data-test-motion-start')) ?? 'NaN')
      t.expectThat.equal(start < 180, true, `the glyph starts without a dwell gate (${start} ms)`)
      t.expectThat.equal(before.period, 900, 'the command cursor plays a 900 ms cycle')
      t.expectThat.visible(await t.read.box(scene.copy('current')), 'the changing glyph is painted in the leading slot')
      t.expectThat.equal(after.prompt, before.prompt, 'the command prompt stays fixed as the cursor changes')
      t.expectThat.absent(await t.read.attribute(command('past'), 'data-test-motion-starts'), 'the previous turn never acquired a motion copy')
    }, { frames: true })
  }

  for (const button of [false, true]) {
    test(`a hovered ${button ? 'leading button' : 'row'} keeps its glyph from the first column frame through disclosure`, async (t) => {
      const scene = await mountCommands(t, [['target', 'ok', false, button], ['latest']])
      const row = t.page.locator(`${command('target')} ${t.host('fold.disclosure')}`)
      const toggle = button ? row.locator('button') : row
      await scene.act('remove', 'past')
      const glyph = button ? questionId : iconId
      const native = scene.native('target', glyph)
      await row.hover()
      await t.page.waitForFunction(selector => getComputedStyle(document.querySelector(selector).parentElement).opacity === '0', native, timeout)
      const icon = t.page.locator(native)
      await icon.evaluate(node => node.parentElement.addEventListener('transitionrun', event => {
        if (event.propertyName === 'opacity') node.dataset.testFaded = 'true'
      }))
      await t.prefs({ processRows: 'column' })
      await t.settle()
      t.expectThat.equal(await row.evaluate(node => node.matches(':hover')), true, 'the pointer still rests on the row after the layout change')
      const visible = () => icon.evaluate(node => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      t.expectThat.equal(await visible(), true, 'the native icon is visible while hovered')
      t.expectThat.absent(await icon.getAttribute('data-test-faded'), 'the native icon never fades in from transparent in column mode')
      const arrow = await toggle.evaluate(node => {
        const style = getComputedStyle(node, '::after')
        return style.content === 'none' ? null : parseFloat(style.width)
      })
      t.expectThat.equal(arrow > 0, true, 'the toggle carries the trailing arrow')
      const clickArrow = async () => {
        const position = await row.evaluate((node, [button, width]) => {
          const box = node.getBoundingClientRect()
          const right = button ? box.right : node.lastElementChild.getBoundingClientRect().right
          return { x: right - box.left + (button ? -width / 2 : width), y: box.height / 2 }
        }, [button, arrow])
        await row.click({ position, ...timeout })
      }
      await clickArrow()
      const copy = t.page.locator(scene.copy('target'))
      await copy.waitFor({ state: 'visible', ...timeout })
      t.expectThat.equal(await copy.locator('use').getAttribute('href'), `#${glyph}`, 'the open row keeps its original glyph')
      await clickArrow()
      await copy.waitFor({ state: 'detached', ...timeout })
      t.expectThat.equal(await visible(), true, 'the native icon takes over on collapse')
    })
  }

  test('an already open question button keeps its native chevron in flat mode', async (t) => {
    const scene = await mountCommands(t, [['question', 'ok', false, 'open']], 'column')
    const copy = t.page.locator(scene.copy('question'))
    await copy.waitFor({ state: 'visible', ...timeout })
    t.expectThat.equal(await copy.locator('use').getAttribute('href'), `#${questionId}`, 'an open question starts with its question mark')
    await t.prefs({ processRows: 'flat' })
    await copy.waitFor({ state: 'detached', ...timeout })
    const button = t.page.locator(`${command('question')} button`)
    await button.hover()
    t.expectThat.visible(await t.read.box(`${command('question')} button > svg`), 'flat mode restores the native button arrow')
  })

  test('inline recall and generic tool icons take over without a running tool card', async (t) => {
    const scene = await mountCommands(t, [])
    const recall = 'dsw-icon-queue-outline-regular'
    const sparkle = 'dsw-icon-sparkle-regular'
    await t.page.evaluate(([recall, sparkle]) => {
      const sprite = document.createElement('div')
      sprite.innerHTML = `<svg width="0" height="0" style="position:absolute">
        <symbol id="${recall}" viewBox="0 0 16 16"><path d="M5 6H11"/><path d="M5 9H8"/><path d="M2 12V2H14V12Z"/></symbol>
        <symbol id="${sparkle}" viewBox="0 0 16 16"><path d="M1 8H11"/><path d="M10 4H15"/><path d="M10 12H14"/></symbol>
      </svg>`
      document.body.append(sprite.firstElementChild)
    }, [recall, sparkle])
    for (const [id, count] of [[recall, 2], [sparkle, 3]]) {
      await scene.act('append', [[id]])
      await t.page.locator(command(id)).evaluate((card, m) => {
        card.removeAttribute(m.variant)
        const slot = card.querySelector(m.disclosure).firstElementChild.firstElementChild
        if (m.id === m.recall) {
          for (const [name, value] of m.attrs) slot.setAttribute(name, value)
          slot.firstElementChild.removeAttribute(m.icon)
        } else slot.firstElementChild.setAttribute(m.icon, m.id)
        slot.querySelector('use').setAttribute('href', `#${m.id}`)
      }, { id, recall, attrs: t.host.attributes('chat.recall-icon'), icon: t.host('chat.icon'), variant: t.host('chat.row-variant'), disclosure: t.host('fold.disclosure') })
      await t.page.waitForFunction(([selector, count]) => {
        const paths = document.querySelectorAll(`${selector} > path`)
        return Array.from(paths).filter(path => path.getAnimations().some(animation =>
          animation.playState === 'running' && animation.effect.getTiming().duration === 1100)).length === count
      }, [scene.copy(id), count], timeout)
    }
  })

  test('a fast command keeps looping through the gap before the next tool', async (t) => {
    const scene = await mountCommands(t, [['quick', 'quick']])
    const before = await scene.motion('quick')
    t.expectThat.equal(await t.read.attribute(command('quick'), t.host('chat.phase')), 'ok', 'the tool completed before the first frame of its loop')
    const glyph = await scene.glyph('quick')
    const loop = await glyph.evaluateHandle((node) => node.querySelector('path:last-child').getAnimations().find((animation) => animation.effect.getTiming().iterations === Infinity))
    await t.page.waitForFunction(([animation, through]) => animation?.playState === 'running' && animation.currentTime >= through, [loop, before.time + before.period], timeout)
    t.expectThat.equal(await glyph.evaluate((node) => node.isConnected), true, 'the same glyph still moves one cycle into the tool gap')
    await loop.dispose()
    await glyph.dispose()
  }, { frames: true })

  test('new parallel rows move only the last glyph and let the old one come to rest', async (t) => {
    const running = t.host('chat.think-running')
    const scene = await mountCommands(t, [['first', running]])
    await scene.motion('first')
    const old = await scene.glyph('first')
    const at = await scene.act('append', [['middle', running], ['latest', running]])
    await scene.motion('latest')
    t.expectThat.equal(await old.evaluate((node) => node.getAnimations({ subtree: true }).some((animation) =>
      animation.playState === 'running' && animation.effect?.getTiming().iterations === Infinity)), false, 'the previous loop stops when the latest starts')
    await removed(t, scene, 'first', old, at)
    t.expectThat.absent(await t.read.attribute(command('middle'), 'data-test-motion-starts'), 'an earlier parallel call never starts a loop')
    t.expectThat.equal(await t.read.count(scene.copies), 1, 'one motion glyph remains in the turn')
  }, { frames: true })

  test('scrolling away and folding the latest row pause its loop without promoting an earlier row', async (t) => {
    const scene = await mountCommands(t, [['older', 'ok'], ['latest', 'ok']])
    await scene.motion('latest')
    const glyph = await scene.glyph('latest')
    const loop = await glyph.evaluateHandle((node) => node.lastElementChild.getAnimations()[0])
    const body = await glyph.evaluateHandle((node, selector) => node.closest(selector), t.host('process.body'))
    const waitFor = (state) => t.page.waitForFunction(([effect, expected]) => effect.playState === expected, [loop, state], timeout)
    await body.evaluate(node => {
      node.style.maxHeight = '18px'
      node.style.overflow = 'auto'
      node.scrollTop = 0
    })
    await waitFor('paused')
    await body.evaluate(node => { node.scrollTop = node.scrollHeight })
    await waitFor('running')
    await body.evaluate(node => node.setAttribute('hidden', 'until-found'))
    await waitFor('paused')
    await body.evaluate(node => node.removeAttribute('hidden'))
    await waitFor('running')
    t.expectThat.absent(await t.read.attribute(command('older'), 'data-test-motion-starts'), 'history stayed static')
    t.expectThat.equal(await t.read.attribute(command('latest'), 'data-test-motion-starts'), '1', 'the same loop resumes')
    await Promise.all([body.dispose(), loop.dispose(), glyph.dispose()])
  }, { frames: true })

  test('a nested disclosure takes and returns motion within the same reasoning item', async (t) => {
    const scene = await mountCommands(t, [['original', undefined, true]])
    await scene.motion('original')
    const original = await scene.glyph('original')
    await scene.act('nest', 'original', ['nested'])
    await scene.motion('nested')
    await removed(t, scene, 'original', original)

    const nested = await scene.glyph('nested')
    await scene.act('remove', 'nested')
    await scene.motion('original')
    t.expectThat.absent(await nested.evaluate((node) => node.getAnimations({ subtree: true }).length), 'removing the deeper disclosure clears its loop')
    t.expectThat.equal(await t.read.count(scene.copies), 1, 'the original disclosure is the only motion glyph again')
    await nested.dispose()
  })

  for (const result of ['completed', 'cancelled', 'failed']) {
    test(`a ${result} turn restores the native glyph even if the tool still says running`, async (t) => {
      const scene = await mountCommands(t, [['current', t.host('chat.think-running')]])
      await scene.motion('current')
      const glyph = await scene.glyph('current')
      await scene.act('finish', result)
      await removed(t, scene, 'current', glyph)
    })
  }

  test('the next empty turn and the next session cannot replay earlier work', async (t) => {
    const scene = await mountCommands(t, [['first']])
    await scene.motion('first')
    const first = await scene.glyph('first')
    await scene.act('finish', 'completed')
    await removed(t, scene, 'first', first)
    const starts = await t.read.attribute(command('first'), 'data-test-motion-starts')
    await scene.act('begin')
    await t.settle()
    t.expectThat.equal(await t.read.attribute(command('first'), 'data-test-motion-starts'), starts, 'a running turn without process rows cannot replay the previous turn')
    await scene.act('append', [['next']])
    await scene.motion('next')
    t.expectThat.equal(await t.read.attribute(command('first'), 'data-test-motion-starts'), starts, 'the new tool starts without replaying the previous turn')
    const next = await scene.glyph('next')
    await scene.act('switchSession')
    await t.settle()
    t.expectThat.absent(await t.read.count(scene.copies), 'the other session starts without a motion glyph')
    t.expectThat.absent(await next.evaluate((node) => node.getAnimations({ subtree: true }).length), 'the replaced session releases its loop')
    await next.dispose()
  })

  test('reduced motion and the chat-animation switch both restore the native glyph', async (t) => {
    const scene = await mountCommands(t, [['current']])
    for (const [off, on] of [[{ motion: 'reduced' }, { motion: 'full' }], [{ chatAnimations: false }, { chatAnimations: true }]]) {
      await scene.motion('current')
      const glyph = await scene.glyph('current')
      await t.prefs(off)
      await removed(t, scene, 'current', glyph)
      await t.prefs(on)
    }
    await scene.motion('current')
  })
})
