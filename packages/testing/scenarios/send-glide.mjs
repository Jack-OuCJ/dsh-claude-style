/**
 * send-glide.mjs — whether the transcript a reader has above moves down, or
 * jumps a whole row in one frame, from the moment a message is sent until its
 * answer has streamed (D118, D92).
 *
 * The host pins its end outright in each commit a submission brings: the echo,
 * the row that replaces it with the turn's first rows, the answer's first
 * block. The stream slide carries each pin, so the rows already on screen
 * glide up in one direction. Three sends are read on one transcript: one from
 * the end, one with a draft of several lines (the composer shrinks in the same
 * frame the echo arrives), and one from a reading position further up.
 *
 * The lane's shared trace is sampled in each frame's animation callbacks, where
 * a pin the host wrote in a commit between two frames shows before the size
 * observation of that frame puts the column back down. These sends are sampled
 * at the end of each frame instead: an observer made after the host's and the
 * skin's runs after theirs, and a probe element changing width every frame
 * makes it run once per frame.
 */
import {
  ASSISTANT_STEP_KIND, CHAT_ANSWER_ROW_SELECTOR, CHAT_RUNNING_HOLDING_ATTRIBUTE, CHAT_RUNNING_ICON_SELECTOR,
  CHAT_RUNNING_TEXT_SELECTOR, CHAT_TURN_ATTRIBUTE, CONTEXT_ROW_KIND, FLOW_BLOCK_SELECTOR, FLOW_KIND_ATTRIBUTE,
  MESSAGE_ACTION_ROW_SELECTOR, MESSAGE_BUBBLE_SELECTOR, PROCESS_GROUP_SELECTOR,
} from '@dsh-claude-style/contracts/dom'
import { CONVERSATION_PARTS } from '@dsh-claude-style/engine/parts-table'
import { HOST, MARKS } from '../lane.mjs'
import { bound } from '../bounds.mjs'
import { SCRIPTS } from '../mock-llm.mjs'
import { waitForTurn } from '../prompt.mjs'
import { surfaceAttribute, surfaceSelector } from '../surface.mjs'
import { readMotion, sampleTiming } from './send-motion.mjs'

const SEND = `${HOST.composerCard} button[${surfaceAttribute('skin.part')}~="${CONVERSATION_PARTS.primary}"]:visible`
const LIVE = `${HOST.running}:not([${CHAT_RUNNING_HOLDING_ATTRIBUTE}])`

/** How far a row on screen may move down between two frames, in pixels. */
const DOWN_PX = bound('sendGlideMovePx')

/** Start the end-of-frame sampler on the rows on screen now; `__sendGlide.stop()` returns its frames. */
async function startSampler(page) {
  await page.evaluate((host) => {
    const scroller = document.querySelector(host.scroller)
    const column = scroller.querySelector(host.flow)
    const box = scroller.getBoundingClientRect()
    const card = document.querySelector(host.composerCard)
    // A fresh echo and a keyed user row can coexist. Keep both candidates until
    // the host hands over; a repeated draft has the same words as an older row.
    const turn = (row) => row.getAttribute(host.turn) ?? row
    const blocks = [...column.querySelectorAll(host.block)]
    const history = new Set(blocks.map(turn))
    const fresh = (selector) => [...column.querySelectorAll(selector)].filter((row) => !history.has(turn(row)))
    // The rows the reader has in view when the message is sent.
    const rows = blocks
      .filter((row) => row.parentElement.closest(host.block) === null)
      .filter((row) => {
        const rect = row.getBoundingClientRect()
        return rect.height > 0 && rect.bottom > box.top && rect.top < box.bottom
      })
    const moving = (element) => element.getAnimations().some((animation) =>
      (animation.pending || animation.playState === 'running') && animation.effect.getKeyframes().some((frame) =>
        frame.transform !== undefined || frame.translate !== undefined || frame.scale !== undefined))
    const visible = (element, bottom) => {
      if (!element?.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return 0
      const rect = element.getBoundingClientRect()
      const width = Math.min(rect.right, box.right) - Math.max(rect.left, box.left)
      return width > 0 ? Math.max(0, Math.min(rect.bottom, bottom) - Math.max(rect.top, box.top)) : 0
    }
    // The sticky canvas and its ::after mask can obscure the message even if
    // the wording itself is transparent. The mask does not take pointer hits.
    const uncovered = (running, bottom) => {
      if (!visible(running, bottom)) return bottom
      const rect = running.getBoundingClientRect()
      const paints = (style) => style.backgroundColor !== 'rgba(0, 0, 0, 0)' && Number(style.opacity) > 0
      if (paints(getComputedStyle(running))) return rect.top
      const mask = getComputedStyle(running, '::after')
      return mask.content !== 'none' && paints(mask) ? rect.bottom : bottom
    }
    const waitPaint = (running, bottom) => {
      if (!running) return null
      // As in waitLine, read the displayed copy, not the hidden text sizer.
      // A live region also carries the words before the visual line appears.
      const loader = running.querySelector(host.loader)
      const copy = [...running.querySelectorAll(host.copy)].find((node) => visible(node, bottom) && node.textContent.trim())
      const native = [host.words, host.icon].some((selector) => visible(running.querySelector(selector), bottom))
      if (!copy && !visible(loader, bottom) && !native) return null
      let opacity = 1
      for (let node = copy ?? loader; node && node !== column; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity)
      return { word: copy?.textContent ?? null, icon: visible(loader, bottom) > 0, native, opacity, y: running.getBoundingClientRect().top }
    }
    const seat = row => row ? row.getBoundingClientRect().height + parseFloat(getComputedStyle(row).marginTop) : 0
    const frames = []
    let stopped = false
    const sample = () => {
      const running = column.querySelector(host.live)
      const input = card.getBoundingClientRect().top
      const bottom = uncovered(running, input)
      const candidates = fresh(`${host.echo}, ${host.userRow}`)
      const bubbles = candidates.map((row) => row.matches(host.bubble) ? row : row.querySelector(host.bubble)).filter(Boolean)
      const drawn = bubbles.filter((bubble) => visible(bubble, bottom))
      // The flight wrapper has zero area. Its second layer is the moving plate
      // above the halo (the same geometry the lane records for sendFull).
      const ghost = document.querySelector(host.sendGhost)
      const mover = ghost?.firstElementChild
      const plate = mover?.children[1]
      const flight = visible(plate, innerHeight)
      const bubble = flight ? plate : drawn[0]
      const target = bubbles.at(-1)?.getBoundingClientRect()
      const record = fresh(host.context)[0]
      const group = record?.closest(host.group)
      const transform = getComputedStyle(column).transform
      const steps = fresh(host.step).filter((row) => row.textContent.trim() && row.getBoundingClientRect().height > 0)
      frames.push({
        // A busy resize delivery can be very late in wall time. The compositor
        // sampled the timeline at the start of this same frame (D92).
        t: Number(document.timeline.currentTime),
        top: scroller.scrollTop,
        height: scroller.scrollHeight,
        column: column.getBoundingClientRect().height,
        offset: transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42,
        sliding: moving(column),
        input,
        mascot: document.querySelector(host.mascot)?.getBoundingClientRect().bottom ?? null,
        running: column.querySelector(host.running) !== null,
        live: running !== null,
        seat: seat(running),
        records: seat(group),
        wait: waitPaint(running, input),
        actions: candidates.map((row) => {
          const bar = row.querySelector(host.actions)
          // A transparent button can still take a click. Ignore opacity and
          // measure the layout box before the entrance transform scales it.
          return { height: bar?.offsetHeight, cssVisible: bar?.checkVisibility({ visibilityProperty: true }) }
        }),
        echo: candidates.some((row) => row.matches(host.echo)),
        user: candidates.some((row) => row.matches(host.userRow)),
        growing: candidates.some(moving),
        ghost: ghost !== null,
        flight,
        bubble: bubble?.getBoundingClientRect().top ?? null,
        // A destination still behind the composer cannot take over the words.
        chase: flight && target && target.bottom <= input && mover.getAnimations().some(a => a.playState === 'finished')
          ? Math.abs(plate.getBoundingClientRect().top - target.top) : 0,
        record: visible(group, bottom) && visible(record, bottom) ? record.getBoundingClientRect().top : null,
        exposed: visible(drawn[0], bottom),
        masked: bubbles.some((bubble) => visible(bubble, input) - visible(bubble, bottom) > host.tolerance),
        content: steps.length > 0,
        answer: steps.some((row) => row.matches(host.answer)),
        streaming: column.querySelector(host.streaming) !== null,
        rows: rows.map((row) => row.isConnected ? row.getBoundingClientRect().top : null),
      })
    }
    const pulse = document.createElement('div')
    pulse.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none'
    document.body.append(pulse)
    const observer = new ResizeObserver(() => { if (!stopped) sample() })
    observer.observe(pulse)
    let wide = false
    const tick = () => {
      if (stopped) return
      wide = !wide
      pulse.style.width = wide ? '2px' : '1px'
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    window.__sendGlide = {
      answered: () => frames.at(-1)?.answer === true,
      settled() {
        const last = frames.at(-1)
        return last?.user && last.exposed > 0 && !last.ghost && !last.growing && !last.sliding
      },
      stop() {
        stopped = true
        observer.disconnect()
        pulse.remove()
        return frames
      },
    }
  }, {
    ...MARKS, block: FLOW_BLOCK_SELECTOR, turn: CHAT_TURN_ATTRIBUTE, bubble: MESSAGE_BUBBLE_SELECTOR, tolerance: DOWN_PX,
    step: `[${FLOW_KIND_ATTRIBUTE}="${ASSISTANT_STEP_KIND}"]`, answer: CHAT_ANSWER_ROW_SELECTOR,
    context: `[${FLOW_KIND_ATTRIBUTE}="${CONTEXT_ROW_KIND}"]`, group: PROCESS_GROUP_SELECTOR,
    actions: MESSAGE_ACTION_ROW_SELECTOR, live: LIVE, words: CHAT_RUNNING_TEXT_SELECTOR, icon: CHAT_RUNNING_ICON_SELECTOR,
    loader: `[${surfaceAttribute('chat-wait.loader-phase')}]`, copy: surfaceSelector('swap.copy'), mascot: surfaceSelector('mascot.crab'),
  })
}

/** Type a draft line by line, as a reader breaks lines with Shift+Enter. */
async function typeDraft(page, lines) {
  await page.evaluate((selector) => document.querySelector(selector)?.focus(), HOST.composer)
  for (const [index, line] of lines.entries()) {
    if (index > 0) await page.keyboard.press('Shift+Enter')
    await page.keyboard.type(line)
  }
  await page.waitForTimeout(300)
}

/** Send one draft with the sampler running; the frames cover the send until its turn settles. */
async function sampledSend(page, lines, { click = false, quick = false } = {}) {
  await typeDraft(page, lines)
  await startSampler(page)
  await page.waitForTimeout(100)
  if (click) await page.locator(SEND).click()
  else await page.keyboard.press('Enter')
  // A fast answer can mount and close between Playwright's two DOM reads.
  if (quick) await page.waitForFunction(() => window.__sendGlide.answered(), undefined, { timeout: 20000 })
  else await page.waitForSelector(LIVE, { state: 'attached', timeout: 20000 })
  // The previous turn already has a footer, and there can be a gap between
  // this turn's status appearing and its first streaming phase (D92).
  await page.waitForSelector(HOST.running, { state: 'detached', timeout: 90000 })
  await waitForTurn(page)
  // An immediate answer may finish while the copy still has a row to catch.
  if (quick) await page.waitForFunction(() => window.__sendGlide.settled(), undefined, { timeout: 20000 })
  await page.waitForTimeout(300)
  return page.evaluate(() => window.__sendGlide.stop())
}

/**
 * What a send did to the rows on screen, from the press until the turn stopped
 * running: the turn's end folds its process rows, which shrinks the column
 * under the tail by design (stream-jitter.mjs), and is no part of the send.
 * Whole-row jumps are read over the arrival alone, until the answer's first
 * block streams: from there the stream slide stands down while a fold glides
 * (D118), and the pieces arriving in that stretch are the stream's, not the
 * send's.
 */
function readSend(frames) {
  let end = frames.findLastIndex((frame) => frame.running)
  if (end === -1) end = frames.length - 1
  let arrived = frames.findIndex((frame) => frame.streaming)
  if (arrived === -1 || arrived > end) arrived = end
  const span = frames.slice(0, end + 1)
  const { cadence } = sampleTiming(span)
  const highest = [...span[0].rows]
  let retreat = 0
  let down = 0
  let worstDown = 0
  let biggest = 0
  let moved = 0
  let pin = 0
  for (let at = 1; at < span.length; at += 1) {
    const before = span[at - 1]
    const after = span[at]
    const arrival = at <= arrived
    if (arrival) pin = Math.max(pin, after.top - before.top)
    // While the answer streams the host rewraps its last line as words arrive,
    // and the bottom pin moves everything down with that shorter content; no
    // slide is involved. Through the arrival every frame counts: a composer
    // shrinking under the press is the bounce this scenario is about.
    if (!arrival && after.height < before.height) continue
    let frameMoved = false
    for (let row = 0; row < after.rows.length; row += 1) {
      if (before.rows[row] === null || after.rows[row] === null) continue
      const by = after.rows[row] - before.rows[row]
      if (by > DOWN_PX) {
        down += 1
        worstDown = Math.max(worstDown, by)
      }
      if (!arrival) continue
      // A sequence of sub-pixel retreats can exceed the tolerance together.
      highest[row] = Math.min(highest[row], after.rows[row])
      retreat = Math.max(retreat, after.rows[row] - highest[row])
      // A skipped paint spans more than one refresh, even on a smooth path.
      const perRefresh = -by * cadence / Math.max(cadence, after.t - before.t)
      if (perRefresh > DOWN_PX / 2) frameMoved = true
      biggest = Math.max(biggest, perRefresh)
    }
    if (frameMoved) moved += 1
  }
  return { frames: span.length, rows: frames[0].rows.length, down, worstDown, retreat, biggest, moved, pin }
}

function motionChecks(check, name, frames) {
  const timing = sampleTiming(frames)
  // Never splice different history rows if the host virtualizes one of them.
  const index = frames[0]?.rows.findLastIndex((_, i) => frames.every(frame => frame.rows[i] !== null))
  const track = position => readMotion(frames, position, timing.cadence, DOWN_PX)
  const history = track(frame => frame.rows[index])
  const bubble = track(frame => frame.bubble)
  const record = track(frame => frame.record)
  const wait = track(frame => frame.wait?.y)
  const chase = Math.max(0, ...frames.map(frame => frame.chase))
  const evidence = data => JSON.stringify(data, (_, value) => typeof value === 'number' ? Math.round(value * 10) / 10 : value)
  const smooth = path => path?.continuous && path.reverse <= DOWN_PX && path.remaining <= 2 * DOWN_PX
  return [
    check(`${name}: 采样覆盖历史消息和可见气泡的运动，单独记录长帧间隔`,
      history?.peak > 0 && bubble?.peak > 0, evidence({ ...timing, record, wait })),
    check(`${name}: 历史消息没有反向、速度突变或中途停顿`, smooth(history), evidence(history)),
    check(`${name}: 可见气泡连续移动，交接时没有停顿再追赶`,
      smooth(bubble) && chase <= DOWN_PX + bubble.peak * timing.cadence / 1000, evidence({ bubble, chase })),
  ]
}

/** Reasoning adds rows of its own before the answer streams. Only the silent
 * part of the scripted turn isolates the wait line's effect on the layout. */
function waitChecks(check, name, mode, frames) {
  const content = frames.findIndex((frame) => frame.content)
  const silent = frames.slice(0, Math.max(0, content))
  const echo = silent.find((frame) => frame.echo || frame.user)
  const live = silent.find((frame) => frame.live)
  const first = silent.findIndex((frame) => frame.wait !== null)
  const shown = first < 0 ? [] : silent.slice(first)
  const elapsed = (frame) => frame && echo ? `${Math.round(frame.t - echo.t)}ms` : 'missing'
  const flight = silent.some((frame) => frame.flight > 0)
  const growth = silent.some((frame) => frame.growing)
  const entered = silent.findIndex((frame) => frame.exposed > 0 || frame.flight > 0)
  const broken = silent.find((frame, index) => index >= entered &&
    (frame.masked || (frame.exposed > 0) === (frame.flight > 0)))
  const opened = silent.findIndex(frame => frame.seat > 0)
  const before = silent[opened - 1]
  const last = shown.at(-1)
  const moving = frame => frame.ghost || frame.growing || frame.sliding || Math.abs(frame.offset) > DOWN_PX
  const opening = silent.slice(opened)
  const overlap = !before || moving(before) || opening.some(moving) || first < opened
  const positions = ['input', 'mascot']
  const shifted = before && positions.filter((key) => shown.some((frame) =>
    frame[key] === null || before[key] === null || Math.abs(frame[key] - before[key]) > DOWN_PX))
  // A hidden placeholder changes the column even when the status is absent.
  // After landing, each increase in the seat must already be in the host pin.
  const entrance = silent.slice(silent.indexOf(echo))
  const travels = before && echo && echo.seat === 0 && last?.seat > 0 && last.bubble !== null &&
    opening.some(frame => frame.seat > 0 && frame.seat < last.seat) &&
    opening.every((frame, i) => frame.seat >= (opening[i - 1]?.seat ?? 0) &&
      Math.abs(frame.top - before.top - frame.seat) <= DOWN_PX) &&
    entrance.some(frame => frame.sliding && frame.offset > 0) &&
    entrance.every(frame => {
      const moved = frame.top - echo.top + echo.offset - frame.offset
      const together = frame.ghost || frame.growing || frame.exposed === 0 ||
        Math.abs(frame.bubble - last.bubble - (last.top - frame.top + frame.offset)) <= DOWN_PX
      return together && Math.abs(frame.column - echo.column - (frame.records - echo.records) - frame.seat) <= DOWN_PX &&
        frame.rows.every((top, i) => top === null || echo.rows[i] === null ||
          Math.abs(echo.rows[i] - top - moved) <= DOWN_PX)
    })
  const settledBar = last?.actions.at(-1)
  const earlyBar = silent.find((frame) => (frame.echo || frame.ghost || frame.growing || (frame.seat > 0 && frame.sliding && frame.offset > DOWN_PX)) &&
    frame.actions.some((bar) => bar.cssVisible || bar.height !== settledBar?.height))
  const opacity = shown.map((frame) => frame.wait?.opacity ?? 0)
  return [
    check(`${name}: 等待行出现前读到本轮消息，随后读到正文`,
      echo && live && first > entered && entered >= 0 && frames.some((frame) => frame.answer),
      `from echo or user: status attached=${elapsed(live)}, visible=${elapsed(shown[0])}, content=${elapsed(frames[content])}`),
    check(`${name}: 气泡从入场到正式消息始终可见，等待行没有遮住气泡`,
      flight === (mode === 'flight') && growth === (mode === 'grow') && entered >= 0 && !broken &&
        silent.at(-1).user && silent.at(-1).exposed > 0,
      `flight=${flight}, grow=${growth}, first visible=${elapsed(silent[entered])}, break=${broken ? JSON.stringify(broken) : 'none'}`),
    check(`${name}: 回显与气泡入场时操作栏隐藏并保留原高度，停稳后解除隐藏`,
      settledBar?.cssVisible && settledBar.height > 0 && !earlyBar,
      `settled=${JSON.stringify(settledBar)}, early=${JSON.stringify(earlyBar?.actions)}`),
    check(`${name}: 列表和气泡停稳后，等待内容只淡入一次`,
      shown.length > 0 && !overlap &&
        shown.every((frame) => frame.wait?.word && frame.wait.icon && !frame.wait.native) &&
        opacity.some((value) => value > 0 && value < 1) && opacity.at(-1) === 1 &&
        opacity.every((value, i) => i === 0 || value >= opacity[i - 1]),
      `attached=${elapsed(live)}, visible=${elapsed(shown[0])}, overlap=${overlap}, opacity=${[...new Set(opacity)].join(',')}`),
    ...motionChecks(check, name, silent.slice(0, opened)),
    check(`${name}: 回显不占等待空间，停稳后历史和气泡随等待行逐帧上移，输入框和桌宠基座保持原位`,
      travels && shifted?.length === 0 && shown.some((frame) => frame.rows.some((top) => top !== null)),
      `shifted=${shifted?.join(',') ?? 'no preceding frame'}, before=${JSON.stringify(before)}, visible=${JSON.stringify(shown[0])}`),
  ]
}

function sendGlideScenario({ check }, messageEnter) {
  // A silent interval isolates the entrance. The last request exercises the
  // opposite ordering: the provider answers before the slide settles.
  const delayed = { ...SCRIPTS.long.conversation[0], holdMs: 1200 }
  return {
    script: { ...SCRIPTS.long, conversation: [SCRIPTS.long.conversation[0], delayed, delayed, delayed, { text: ['OK'] }] },
    // The end-of-frame sampler owns each send. Avoid a second layout read
    // of the same moving transcript in the lane's earlier animation callback.
    trace: false,
    delayMs: 40,
    viewport: { width: 1280, height: 600 },
    patch: [
      '- id: ui-skin-claude-style', '  config:', '    chatAnimations: true', '    chatWait: true',
      messageEnter === 'off' ? '    chatSend: false' : `    messageEnter: ${messageEnter}`,
    ],
    prompt: 'fill the transcript',
    async afterTurn(context) {
      const { page } = context
      const scroller = page.locator(HOST.scroller)
      await page.waitForTimeout(600)
      context.notes.sends = {}
      const greeting = ['hello again']
      context.notes.sends.end = await sampledSend(page, greeting)
      await page.waitForTimeout(600)
      context.notes.sends.lines = await sampledSend(page, ['a draft', 'of several', 'lines', 'sent at once'], { click: true })
      await page.waitForTimeout(600)
      // A reader's own wheel away from the end, as far as a screen and a half.
      const box = await scroller.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3)
      await page.mouse.wheel(0, -900)
      await page.waitForTimeout(800)
      context.notes.sends.away = await sampledSend(page, greeting)
      await page.waitForTimeout(600)
      context.notes.quick = await sampledSend(page, greeting, { quick: true })
    },
    async assert({ notes, session }) {
      const checks = []
      for (const [name, frames] of Object.entries(notes.sends ?? {})) {
        const read = readSend(frames)
        checks.push(
          check(`${messageEnter} ${name}: 逐帧采样跟上了这次发送`, read.frames > 15 && read.rows > 0 && read.pin > 0,
            `${read.frames} frames, ${read.rows} rows in view, largest pin ${read.pin}px`),
          check(`${messageEnter} ${name}: 屏幕上已有的消息没有往下走`, read.down === 0 && read.retreat <= DOWN_PX,
            `downward row-frames=${read.down}, worst ${read.worstDown}px, cumulative retreat ${read.retreat}px`),
          ...waitChecks(check, `${messageEnter} ${name}`, messageEnter, frames),
          // The host pins whole rows at once; a row that moves by the whole pin in
          // one frame is the jump this scenario is about. Slid, the first frame of a
          // glide carries a share of it, well under half on the glide curve.
          check(`${messageEnter} ${name}: 宿主的整行吸附被滑开，没有一帧跳过去`, read.biggest <= read.pin / 2 && read.moved > 0,
            `largest one-frame move ${read.biggest}px against the largest pin ${read.pin}px, over ${read.moved} moving frames`),
        )
      }
      checks.push(check('三次发送都读到了', Object.keys(notes.sends ?? {}).length === 3, Object.keys(notes.sends ?? {}).join(', ')))
      const quick = notes.quick
      const answer = quick.find((frame) => frame.answer)
      const flash = quick.find((frame) => frame.wait !== null)
      checks.push(...motionChecks(check, `${messageEnter} quick`, quick))
      checks.push(check('短回复直接出现，结束后没有迟到的等待提示',
        answer && !flash && !quick.at(-1).running && quick.every(frame => frame.answer || !frame.seat),
        `answer=${answer?.t}, status=${flash?.t ?? 'none'}`))
      checks.push(check('控制台没有异常', session.problems.length === 0, session.problems.slice(0, 3).join(' | ')))
      return checks
    },
  }
}

export { sendGlideScenario }
