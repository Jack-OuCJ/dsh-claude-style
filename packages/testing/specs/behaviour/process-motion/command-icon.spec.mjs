/**
 * @capability process-motion
 * @features process-motion,process-column
 * @risk The latest tool looks finished while a turn is working, several icons move at once, or an ended turn or another session replays tool motion.
 */
import { CONVERSATION_PARTS } from '@dsh-claude-style/engine/parts-table'
import { spec } from '../../fixtures/behaviour.mjs'
import { partClass } from '../../fixtures/parts.mjs'

const command = (id) => `[data-test-command="${id}"]`
const symbolId = (name) => `dsw-icon-${name}${name === 'sparkle' ? '' : '-outline'}-regular`
const iconId = symbolId('api')
const terminalId = symbolId('terminal')
const questionId = symbolId('question')
const timeout = { timeout: 5000 }

// Preserve the host sprite's stroke order and non-scaling ink at 14px (D92).
const paths = (...lines) => lines.map(d => `<path vector-effect="non-scaling-stroke" d="${d}"/>`).join('')
const symbols = Object.entries({
  api: paths('M2 3L7 8L2 13', 'M9 13H14'),
  terminal: '<rect x="1" y="2" width="14" height="12" rx="2"/>' + paths('M4 6L6 8L4 10', 'M8 10H12'),
  question: paths('M5 6a3 3 0 1 1 4 3L8 10v1M8 12v1'),
  think: paths('M3 3Q12 4 13 13Z', 'M3 13Q4 4 13 3Z', 'M7 8H9'),
  search: paths('M2 7a5 5 0 1 1 10 0a5 5 0 1 1 -10 0', 'M10 10L15 15'),
  browse: paths('M5 6H11', 'M5 9H8', 'M2 14V2H14V14Z'),
  edit: paths('M7 2H2V14H14V9', 'M8 8L14 2'),
  globe: paths('M2 8a6 6 0 1 1 12 0a6 6 0 1 1 -12 0', 'M2 8H14', 'M8 14C4 14 4 2 8 2', 'M8 14C12 14 12 2 8 2'),
  checklist: paths('M2 5H4', 'M6 5H14', 'M2 11H4', 'M6 11H14'),
  agents: '<rect x="1" y="5" width="9" height="8"/>' + paths('M5 5V3') + '<circle cx="4" cy="8" r="1"/><circle cx="7" cy="8" r="1"/>' + paths('M3 11H8', 'M10 4H14V11', 'M11 4V2'),
  sparkle: paths('M1 8L6 3L11 8L6 13Z', 'M10 4L12 2L14 4L12 6Z', 'M10 12L12 10L14 12L12 14Z'),
  'context-injection': paths('M2 8V14H14V8', 'M8 1V9', 'M5 6L8 9L11 6', 'M6 12H10'),
  queue: paths('M5 6H11', 'M5 9H8', 'M2 12V2H14V12Z'),
}).map(([name, strokes]) => `<symbol id="${symbolId(name)}" viewBox="${name === 'think' ? '.75 .75 14.5 14.5' : '0 0 16 16'}" fill="none" stroke="currentColor" stroke-width="1">${strokes}</symbol>`).join('')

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
      ${m.symbols}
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
    function call(content, [id, state, options = {}], parent = content) {
      const { reasoning, button, glyph = button ? m.questionId : iconId, variant = button ? 'others' : 'bash', tool = button ? 'ask_user_question' : null } = options
      const rowAttrs = reasoning ? [[m.kind, m.stepKind], [m.groupPart, m.reasoning]] : [[m.kind, m.toolKind]]
      const item = make('div', parent === content ? rowAttrs : [])
      const card = make('div', [['data-test-command', id]])
      if (variant) card.setAttribute(m.variant, variant)
      if (tool) card.setAttribute(m.tool, tool)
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
      if (options.recall) {
        for (const [name, value] of m.recall) idle.setAttribute(name, value)
        idle.firstElementChild.removeAttribute(m.icon)
      }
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
      symbols,
      recall: host.attributes('chat.recall-icon'),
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
  const scene = {
    copy,
    async tool(id, name, period, phases, variant = 'others') {
      const options = {
        glyph: symbolId(name), variant, tool: variant === 'others' ? id : null,
        reasoning: id === 'think', button: name === 'question', recall: name === 'queue',
      }
      await scene.act('append', [[id, undefined, options]])
      return cycle(t, scene, id, period, phases)
    },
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
  return scene
}

const glyphVisible = icon => icon.evaluate(node => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
const waitForChevron = (t, native) => t.page.waitForFunction(selector => getComputedStyle(document.querySelector(selector).parentElement).opacity === '0', native, timeout)

// Seeking or pausing can repaint a stale compositor layer. Compare the actual
// glyph during uninterrupted playback before inspecting individual phases.
async function expectPaintedMotion(t, selector) {
  const glyph = t.page.locator(selector)
  await glyph.waitFor({ state: 'visible', ...timeout })
  const clip = await glyph.boundingBox()
  const halfCycle = ([selector, wanted]) => {
    const loops = document.querySelector(selector).getAnimations({ subtree: true })
    if (!loops.length || loops.some(loop => loop.effect.getTiming().iterations !== Infinity)) return null
    const { progress, currentIteration } = loops[0].effect.getComputedTiming()
    const half = Math.floor(progress * 2)
    // The iteration disambiguates a capture spanning an entire cycle.
    if (wanted !== null && (half !== wanted || progress - half / 2 > 0.2)) return null
    return { index: currentIteration * 2 + half }
  }
  const captures = []
  const deadline = Date.now() + timeout.timeout
  for (const wanted of [0, 1]) {
    for (;;) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error(`no uninterrupted capture of half ${wanted}`)
      const sample = await t.page.waitForFunction(halfCycle, [selector, wanted], { timeout: remaining })
      const before = await sample.jsonValue()
      await sample.dispose()
      const image = await t.page.screenshot({ clip })
      const after = await t.page.evaluate(halfCycle, [selector, null])
      if (before.index !== after?.index) continue
      captures.push(image)
      break
    }
  }
  t.expectThat.equal(captures[0].equals(captures[1]), false, 'the two halves of the loop paint different pixels')
}

/** Read the computed path properties across real frames (D92). */
function commandInk([selector, previous]) {
  const svg = document.querySelector(selector)
  const [prompt, cursor] = svg?.querySelectorAll('path') ?? []
  const loop = cursor?.getAnimations().find((animation) => animation.playState === 'running' && animation.effect?.getTiming().iterations === Infinity)
  if (!loop) return null
  const ink = (path) => ['opacity', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'transform', 'd'].map((property) => getComputedStyle(path).getPropertyValue(property)).join('|')
  const next = { prompt: ink(prompt), cursor: ink(cursor), period: loop.effect.getTiming().duration, time: Number(loop.currentTime) }
  return next.cursor !== previous ? next : null
}

// Seek the browser's own loops after entry, so a slow frame cannot miss a blink
// or a short landing. The second cycle includes strokes with a delayed start (D92).
async function cycle(t, scene, id, period, phases) {
  const trace = await t.page.waitForFunction(([selector, phases]) => {
    const svg = document.querySelector(selector)
    const loops = svg?.getAnimations({ subtree: true }) ?? []
    if (!loops.length || loops.some(loop => loop.playState !== 'running' || loop.effect.getTiming().iterations !== Infinity)) return null
    const { duration } = loops[0].effect.getTiming()
    const frames = phases.map(phase => {
      for (const loop of loops) loop.currentTime = duration * (1 + phase)
      return Array.from(svg.children, part => {
        const style = getComputedStyle(part)
        const matrix = style.transform === 'none' ? new DOMMatrix() : new DOMMatrix(style.transform)
        return {
          x: matrix.e, y: matrix.f, scaleX: matrix.a, scaleY: matrix.d, turn: matrix.b,
          opacity: Number(style.opacity) * Number(style.strokeOpacity), path: style.getPropertyValue('d'),
          centred: style.transformOrigin.split(' ').every((value, i) => {
            const box = svg.viewBox.baseVal
            return parseFloat(value) === (i ? box.y + box.height / 2 : box.x + box.width / 2)
          }),
          use: part.localName === 'use' ? part.getAttribute('href') : null,
          delay: part.getAnimations()[0]?.effect.getTiming().delay,
        }
      })
    })
    return { periods: [...new Set(loops.map(loop => loop.effect.getTiming().duration))], frames }
  }, [scene.copy(id), phases], timeout)
  const { periods, frames } = await trace.jsonValue()
  await trace.dispose()
  t.expectThat.equal(periods, [period], `${id} strokes share a ${period} ms cycle`)
  return frames
}

async function removed(t, scene, id, glyph, at) {
  await t.page.locator(scene.copy(id)).waitFor({ state: 'detached', ...timeout })
  t.expectThat.absent(await glyph.evaluate((node) => node.getAnimations({ subtree: true }).length), 'the removed copy has no remaining animations')
  t.expectThat.visible(await t.read.box(scene.native(id)), 'the native glyph is painted again')
  t.expectThat.equal(await t.read.attribute(`${scene.native(id)} use`, 'href'), `#${terminalId}`, 'the resting command keeps the framed terminal')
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
      const scene = await mountCommands(t, [['unrelated', 'ok', { variant: 'others' }], ['current']], layout)
      const before = await scene.motion('current')
      const after = await scene.motion('current', before.cursor)
      const start = Number((await t.read.attribute(command('current'), 'data-test-motion-start')) ?? 'NaN')
      t.expectThat.equal(start < 180, true, `the glyph starts without a dwell gate (${start} ms)`)
      t.expectThat.equal(await t.read.attribute(`${scene.native('past')} use`, 'href'), `#${terminalId}`, 'a historical command shows the terminal in its native slot')
      t.expectThat.equal(await t.read.attribute(`${scene.native('unrelated')} use`, 'href'), `#${iconId}`, 'other tools keep the same API symbol')
      const strokes = await t.page.locator(scene.copy('current')).evaluate(svg => Array.from(svg.children, part => part.localName))
      t.expectThat.equal(strokes, ['rect', 'path', 'path'], 'the live command has a frame, prompt and cursor')
      await expectPaintedMotion(t, scene.copy('current'))
      const blink = await cycle(t, scene, 'current', 1000, [0, .499, .501, .999])
      t.expectThat.equal(blink.map(frame => frame[2].opacity), [1, 1, 0, 0], 'the cursor switches sharply halfway through the cycle')
      t.expectThat.visible(await t.read.box(scene.copy('current')), 'the changing glyph is painted in the leading slot')
      t.expectThat.equal(after.prompt, before.prompt, 'the command prompt stays fixed as the cursor changes')
      t.expectThat.absent(await t.read.attribute(command('past'), 'data-test-motion-starts'), 'the previous turn never acquired a motion copy')
    }, { frames: true })
  }

  test('a recycled command slot follows the new tool and its native artwork', async (t) => {
    const scene = await mountCommands(t, [['other'], ['job']])
    await scene.motion('job')
    await t.page.evaluate(({ variant, icon, terminal, other, job }) => {
      document.querySelector(other).setAttribute(variant, 'others')
      const card = document.querySelector(job)
      card.setAttribute(variant, 'others')
      const svg = card.querySelector(`svg[${icon}]`)
      svg.setAttribute(icon, terminal)
      svg.querySelector('use').setAttribute('href', `#${terminal}`)
    }, { variant: t.host('chat.row-variant'), icon: t.host('chat.icon'), terminal: terminalId, other: command('other'), job: command('job') })
    await t.settle()
    t.expectThat.equal(await t.read.attribute(`${scene.native('other')} use`, 'href'), `#${iconId}`, 'the new tool gets its API icon back')
    t.expectThat.equal(await t.read.attribute(`${scene.native('job', terminalId)} use`, 'href'), `#${terminalId}`, 'a host-owned terminal stays intact')
  })

  for (const button of [false, true]) {
    test(`a hovered ${button ? 'leading button' : 'row'} keeps its glyph from the first column frame through disclosure`, async (t) => {
      const scene = await mountCommands(t, [['target', 'ok', { button }], ['latest']])
      const row = t.page.locator(`${command('target')} ${t.host('fold.disclosure')}`)
      const toggle = button ? row.locator('button') : row
      await scene.act('remove', 'past')
      const glyph = button ? questionId : iconId
      const native = scene.native('target', glyph)
      await row.hover()
      await waitForChevron(t, native)
      const icon = t.page.locator(native)
      await icon.evaluate(node => node.parentElement.addEventListener('transitionrun', event => {
        if (event.propertyName === 'opacity') node.dataset.testFaded = 'true'
      }))
      await t.prefs({ processRows: 'column' })
      await t.settle()
      t.expectThat.equal(await row.evaluate(node => node.matches(':hover')), true, 'the pointer still rests on the row after the layout change')
      const visible = () => glyphVisible(icon)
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
      t.expectThat.equal(await copy.locator('use').getAttribute('href'), `#${button ? questionId : terminalId}`, 'the open row keeps its resting glyph')
      await clickArrow()
      await copy.waitFor({ state: 'detached', ...timeout })
      t.expectThat.equal(await visible(), true, 'the native icon takes over on collapse')
    })
  }

  test('a completed thought retains its column glyph under the agy-link hover rule', async (t) => {
    const glyph = symbolId('think')
    const scene = await mountCommands(t, [['thought', 'ok', { reasoning: true, variant: 'think', glyph }], ['latest']], 'column')
    const native = t.page.locator(scene.native('thought', glyph))
    const row = t.page.locator(`${command('thought')} ${t.host('fold.disclosure')}`)
    // agy-link's reasoning sheet asks the host to swap the glyph for a chevron
    // even when the column has already moved disclosure to the end of the row.
    await t.page.addStyleTag({ content: `div[${t.host('chat.row-variant')}="think"] ${t.host('fold.disclosure')}:hover [class*="iconIdle"] { opacity: 0 !important }` })
    await native.evaluate(icon => icon.parentElement.classList.add('host_iconIdle'))
    const visible = () => glyphVisible(native)
    await row.hover()
    t.expectThat.equal(await visible(), true, 'hover leaves the thought in the leading slot')
    await row.click()
    const copy = t.page.locator(scene.copy('thought'))
    await copy.waitFor({ state: 'visible', ...timeout })
    t.expectThat.equal(await copy.locator('use').getAttribute('href'), `#${glyph}`, 'expanded thought has the same glyph')
    await row.click()
    await copy.waitFor({ state: 'detached', ...timeout })
    t.expectThat.equal(await visible(), true, 'collapse restores the hovered thought immediately')
    await t.prefs({ processRows: 'flat' })
    await row.hover()
    await waitForChevron(t, scene.native('thought', glyph))
  })

  test('an already open question button keeps its native chevron in flat mode', async (t) => {
    const scene = await mountCommands(t, [['question', 'ok', { button: 'open' }]], 'column')
    const copy = t.page.locator(scene.copy('question'))
    await copy.waitFor({ state: 'visible', ...timeout })
    t.expectThat.equal(await copy.locator('use').getAttribute('href'), `#${questionId}`, 'an open question starts with its question mark')
    await t.prefs({ processRows: 'flat' })
    await copy.waitFor({ state: 'detached', ...timeout })
    const button = t.page.locator(`${command('question')} button`)
    await button.hover()
    t.expectThat.visible(await t.read.box(`${command('question')} button > svg`), 'flat mode restores the native button arrow')
  })

  test('thinking, searching and writing move the relevant strokes', async (t) => {
    const { tool } = await mountCommands(t, [])
    const [pulse, rest] = await tool('think', 'think', 1600, [.25, .5], 'think')
    t.expectThat.equal(pulse.slice(0, 2).every(orbit => orbit.centred), true, 'the cropped viewBox keeps both orbits centred on the dot')
    t.expectThat.equal([0, 1].every(i => rest[i].turn > pulse[i].turn) && pulse[2].scaleX > rest[2].scaleX, true, 'both orbits turn while the centre pulses')
    for (const [id, variant, period] of [['grep', 'search', 1400], ['glob', 'search', 1400], ['edit', 'edit', 900]]) {
      const [right, bottom, left, top] = await tool(id, variant, period, [0, .25, .5, .75], variant)
      for (const i of variant === 'search' ? [0, 1] : [1]) {
        t.expectThat.equal(right[i].x > left[i].x && bottom[i].y > top[i].y, true, `${id} circles in both axes`)
      }
    }
    const [left, right, pause] = await tool('write', 'edit', 1300, [.15, .3, .8], 'write')
    t.expectThat.equal(left[1].turn < 0 && right[1].turn > 0 && pause[1].turn === 0, true, 'the pen swings both ways and rests')
    const [east, west] = await tool('web_search', 'globe', 2000, [.125, .625])
    const meridians = east.filter((part, i) => part.opacity > 0 && part.scaleX === 1 && part.path !== west[i].path)
    t.expectThat.equal(meridians.length, 2, 'the globe bends both meridians without stretching their ink')
    t.expectThat.equal(Math.abs(meridians[0].delay - meridians[1].delay), 1000, 'the meridians cross half a cycle apart')
  })

  test('reading and background output scroll up, with the terminal cursor trailing the prompt', async (t) => {
    const { tool } = await mountCommands(t, [])
    for (const id of ['read', 'web_fetch', 'job_output']) {
      const output = id === 'job_output'
      const [enter, hold, exit] = await tool(id, output ? 'terminal' : 'browse', 1500, [.12, .5, .92], id === 'read' ? 'read' : 'others')
      for (const i of output ? [1, 2] : [0, 1]) {
        t.expectThat.sequenceMonotonic([enter[i].y, hold[i].y, exit[i].y], `${id} moves up`, 'down')
        t.expectThat.equal(enter[i].opacity < hold[i].opacity && exit[i].opacity < hold[i].opacity, true, `${id} fades in and out`)
      }
      if (output) t.expectThat.equal(hold[2].delay - hold[1].delay, 120, 'the cursor starts 120 ms after the prompt')
    }
  })

  test('team task highlights move during uninterrupted playback', async (t) => {
    const scene = await mountCommands(t, [['team', 'running', { variant: 'others', tool: 'team_task_list', glyph: symbolId('checklist') }]])
    await expectPaintedMotion(t, scene.copy('team'))
  }, { frames: true })

  test('todos draw in order, agents alternate and team tasks still light up', async (t) => {
    const { tool } = await mountCommands(t, [])
    const [first, both, fade] = await tool('todo_write', 'checklist', 1700, [.3, .6, .94])
    t.expectThat.equal(first[1].scaleX > first[3].scaleX && both[3].scaleX > first[3].scaleX, true, 'the second line follows the first')
    t.expectThat.equal([1, 3].every(i => fade[i].opacity < both[i].opacity), true, 'both lines fade together')
    const [front, back] = await tool('subagent', 'agents', 1400, [.15, .55])
    t.expectThat.equal(front[0].y < back[0].y && front[5].y > back[5].y, true, 'the front and back robots take turns jumping')
    const [top, bottom] = await tool('team_task_list', 'checklist', 900, [.25, .58])
    t.expectThat.equal(top[1].opacity > bottom[1].opacity && top[3].opacity < bottom[3].opacity, true, 'team task lines brighten in order')
  })

  test('context, inline recall and generic tool icons move without a running tool card', async (t) => {
    const { tool } = await mountCommands(t, [])
    const [above, landed, bounce] = await tool('context', 'context-injection', 1600, [.1, .5, .82], null)
    t.expectThat.equal([1, 2].every(i => above[i].y < landed[i].y) && bounce[3].scaleX > landed[3].scaleX, true, 'the arrow falls and the tray expands')
    const [opening, open] = await tool('recall', 'queue', 1100, [.2, .6], null)
    t.expectThat.equal(opening[0].scaleX > opening[1].scaleX && [0, 1].every(i => opening[i].scaleX < open[i].scaleX), true, 'both recall lines still extend in order')
    const stars = await tool('others', 'sparkle', 1200, [1 / 6, .5, 5 / 6], null)
    const dimmest = stars.map(frame => frame.findIndex(star => frame.every(other => star.opacity <= other.opacity && star.scaleX <= other.scaleX)))
    t.expectThat.equal(dimmest.sort(), [0, 1, 2], 'a different star shrinks and dims every 400 ms')
  })

  test('questions and replacement artwork jump and land as a single glyph', async (t) => {
    const { tool } = await mountCommands(t, [])
    await t.page.evaluate(id => document.getElementById(id).lastElementChild.remove(), symbolId('search'))
    for (const [id, name] of [['ask_user_question', 'question'], ['grep', 'search']]) {
      const [jump, land, rest] = await tool(id, name, 1300, [.22, .42, .6], name === 'search' ? 'search' : 'others')
      t.expectThat.equal(jump.map(part => part.use), [`#${symbolId(name)}`], `${id} preserves the host artwork`)
      t.expectThat.equal(jump[0].y < rest[0].y && land[0].scaleX > rest[0].scaleX && land[0].scaleY < rest[0].scaleY, true, `${id} jumps and squashes on landing`)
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
    const scene = await mountCommands(t, [['original', undefined, { reasoning: true }]])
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
