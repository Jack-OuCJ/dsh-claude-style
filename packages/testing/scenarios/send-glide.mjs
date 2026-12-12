/**
 * send-glide.mjs — whether the transcript a reader has above moves down, or
 * jumps a whole row in one frame, from the moment a message is sent until its
 * answer has streamed (D95, D92).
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
import { HOST } from '../lane.mjs'
import { bound } from '../bounds.mjs'
import { waitForTurn } from '../prompt.mjs'

/** How far a row on screen may move down between two frames, in pixels. */
const DOWN_PX = bound('sendGlideMovePx')

/** Start the end-of-frame sampler on the rows on screen now; `__sendGlide.stop()` returns its frames. */
async function startSampler(page) {
  await page.evaluate((host) => {
    const scroller = document.querySelector(host.scroller)
    const column = scroller.querySelector(host.flow)
    const box = scroller.getBoundingClientRect()
    // The rows the reader has in view when the message is sent.
    const rows = [...column.querySelectorAll('[data-chat-flow-key]')]
      .filter((row) => row.parentElement.closest('[data-chat-flow-key]') === null)
      .filter((row) => {
        const rect = row.getBoundingClientRect()
        return rect.height > 0 && rect.bottom > box.top && rect.top < box.bottom
      })
    const frames = []
    let stopped = false
    const sample = () => {
      frames.push({
        t: Math.round(Number(document.timeline.currentTime)),
        top: scroller.scrollTop,
        height: scroller.scrollHeight,
        running: column.querySelector(host.running) !== null,
        streaming: column.querySelector(host.streaming) !== null,
        rows: rows.map((row) => (row.isConnected ? Math.round(row.getBoundingClientRect().top * 10) / 10 : null)),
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
      stop() {
        stopped = true
        observer.disconnect()
        pulse.remove()
        return frames
      },
    }
  }, HOST)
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
async function sampledSend(page, lines) {
  await typeDraft(page, lines)
  await startSampler(page)
  await page.waitForTimeout(100)
  await page.keyboard.press('Enter')
  await page.waitForSelector(HOST.running, { state: 'attached', timeout: 20000 })
  // The previous turn already has a footer, and there can be a gap between
  // this turn's status appearing and its first streaming phase (D92).
  await page.waitForSelector(HOST.running, { state: 'detached', timeout: 90000 })
  await waitForTurn(page)
  await page.waitForTimeout(300)
  return page.evaluate(() => window.__sendGlide.stop())
}

/**
 * What a send did to the rows on screen, from the press until the turn stopped
 * running: the turn's end folds its process rows, which shrinks the column
 * under the tail by design (stream-jitter.mjs), and is no part of the send.
 * Whole-row jumps are read over the arrival alone, until the answer's first
 * block streams: from there the stream slide stands down while a fold glides
 * (D95), and the pieces arriving in that stretch are the stream's, not the
 * send's.
 */
function readSend(frames) {
  let end = frames.findLastIndex((frame) => frame.running)
  if (end === -1) end = frames.length - 1
  let arrived = frames.findIndex((frame) => frame.streaming)
  if (arrived === -1 || arrived > end) arrived = end
  const span = frames.slice(0, end + 1)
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
      if (by < -0.5) frameMoved = true
      biggest = Math.max(biggest, -by)
    }
    if (frameMoved) moved += 1
  }
  return { frames: span.length, rows: frames[0]?.rows.filter((top) => top !== null).length ?? 0, down, worstDown, biggest, moved, pin }
}

function sendGlideScenario({ check }, messageEnter) {
  return {
    script: 'long',
    // The end-of-frame sampler owns each send. Avoid a second layout read
    // of the same moving transcript in the lane's earlier animation callback.
    trace: false,
    delayMs: 40,
    viewport: { width: 1280, height: 600 },
    patch: ['- id: ui-skin-claude-style', '  config:', `    messageEnter: ${messageEnter}`],
    prompt: 'fill the transcript',
    async afterTurn(context) {
      const { page } = context
      const scroller = page.locator(HOST.scroller)
      await page.waitForTimeout(600)
      context.notes.sends = {}
      context.notes.sends.end = await sampledSend(page, ['one line from the end'])
      await page.waitForTimeout(600)
      context.notes.sends.lines = await sampledSend(page, ['a draft', 'of several', 'lines', 'sent at once'])
      await page.waitForTimeout(600)
      // A reader's own wheel away from the end, as far as a screen and a half.
      const box = await scroller.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3)
      await page.mouse.wheel(0, -900)
      await page.waitForTimeout(800)
      context.notes.sends.away = await sampledSend(page, ['sent from further up'])
    },
    async assert({ notes, session }) {
      const checks = []
      for (const [name, frames] of Object.entries(notes.sends ?? {})) {
        const read = readSend(frames)
        checks.push(
          check(`${messageEnter} ${name}: 逐帧采样跟上了这次发送`, read.frames > 15 && read.rows > 0 && read.pin > 0,
            `${read.frames} frames, ${read.rows} rows in view, largest pin ${read.pin}px`),
          check(`${messageEnter} ${name}: 屏幕上已有的消息没有往下走`, read.down === 0,
            `downward row-frames=${read.down}, worst ${read.worstDown}px`),
          // The host pins whole rows at once; a row that moves by the whole pin in
          // one frame is the jump this scenario is about. Slid, the first frame of a
          // glide carries a share of it, well under half on the glide curve.
          check(`${messageEnter} ${name}: 宿主的整行吸附被滑开，没有一帧跳过去`, read.biggest <= read.pin / 2 && read.moved > 0,
            `largest one-frame move ${read.biggest}px against the largest pin ${read.pin}px, over ${read.moved} moving frames`),
        )
      }
      checks.push(check('三次发送都读到了', Object.keys(notes.sends ?? {}).length === 3, Object.keys(notes.sends ?? {}).join(', ')))
      checks.push(check('控制台没有异常', session.problems.length === 0, session.problems.slice(0, 3).join(' | ')))
      return checks
    },
  }
}

export { sendGlideScenario }
