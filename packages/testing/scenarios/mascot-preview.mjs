import { readdirSync, readFileSync } from 'node:fs'
import { SOURCE_ONLY } from '../../assets/assets.mjs'
import copy from '../../client/src/features/mascot/mascot.copy.json' with { type: 'json' }
import knitFrames from '../../client/src/features/mascot/knit-girl-frames.json' with { type: 'json' }
import { openSkinSettings } from './settings-route.mjs'

const characters = [
  ['crab', copy.mascotCrab.zh, 'idle-laptop'],
  ['deepy', copy.mascotDeepy.zh, 'idle-spout'],
  ['whalegirl', copy.mascotWhaleGirl.zh, 'swim'],
  ['claudegirl', copy.mascotClaudeGirl.zh],
  ['knitgirl', copy.mascotKnitGirl.zh],
]

async function play(page, preview, button, atlas) {
  const label = await button.innerText()
  await button.click()
  const frame = await preview.getByTitle(label, { exact: true }).elementHandle()
  // A decoded strip must advance beyond its first frame, including after a replay.
  await page.waitForFunction(element => {
    const image = element.contentDocument?.images[0]
    if (!image?.naturalWidth) return false
    const strip = image.parentElement === image.ownerDocument.body ? image : image.parentElement
    const animation = strip.getAnimations()[0]
    return animation?.playState === 'running' && new DOMMatrixReadOnly(getComputedStyle(strip).transform).m41
      !== new DOMMatrixReadOnly(animation.effect.getKeyframes()[0].transform).m41
  }, frame)
  return frame.evaluate((element, atlas) => {
    const image = element.contentDocument.images[0]
    const ink = image.nextElementSibling
    const result = { source: image.currentSrc, masked: ink !== null && getComputedStyle(ink).maskImage !== 'none' }
    if (!atlas) return result
    const columns = 12
    const frameMs = 1000 / 60
    const { effect } = image.getAnimations()[0]
    const { duration, iterations, direction } = effect.getTiming()
    const poses = effect.getKeyframes().slice(0, -1)
    const [first, last] = !atlas.loop ? [0, atlas.frames - 1] : iterations === Infinity ? atlas.loop : [0, atlas.loop[0] - 1]
    result.valid = image.naturalWidth === columns * 276 && image.naturalHeight === Math.ceil(atlas.frames / columns) * 264
      && direction === 'normal'
      && poses.length === last - first + 1 && Math.abs(duration - poses.length * frameMs) < 0.001
      && poses.every((pose, index) => {
        const matrix = new DOMMatrixReadOnly(pose.transform)
        const drawing = first + index
        return matrix.m41 === -(drawing % columns) * element.width && matrix.m42 === -Math.floor(drawing / columns) * element.height
          && Math.abs(pose.computedOffset * duration - index * frameMs) < 0.001
      })
    return result
  }, atlas)
}

async function thinkingLoop(page, preview, pause) {
  const frame = await preview.getByTitle(copy['action-thinking'].zh, { exact: true }).elementHandle()
  // Pause after the opening and follow playback across a loop boundary (D92).
  const loop = await page.waitForFunction(element => element.contentDocument.images[0].getAnimations().find(animation =>
    animation.playState === 'running' && animation.effect.getTiming().iterations === Infinity), frame)
  await pause.click()
  await page.waitForFunction(animation => animation.playState === 'paused' && !animation.pending, loop)
  const iteration = await loop.evaluate(animation => animation.effect.getComputedTiming().currentIteration)
  await preview.getByRole('button', { name: copy.mascotPlay.zh, exact: true }).click()
  await page.waitForFunction(({ loop, iteration }) => loop.playState === 'running'
    && loop.effect.getComputedTiming().currentIteration > iteration, { loop, iteration })
  return loop.evaluate(animation => animation.effect.getKeyframes().every(frame => !new DOMMatrixReadOnly(frame.transform).isIdentity))
}

async function checkCharacter(page, cards, [id, name, sample], check) {
  const card = { name, exact: true }
  const selected = cards.getByRole('button', { ...card, pressed: true })
  if (!await selected.count()) await cards.getByRole('button', card).click()
  await selected.waitFor()
  await page.getByRole('button', { name: copy.mascotPreview.zh, exact: true }).click()
  const preview = page.getByRole('dialog', { name: copy.mascotPreviewTitle.zh.replace('{name}', name), exact: true })
  const actions = preview.getByRole('group')
  const pause = preview.getByRole('button', { name: copy.mascotPause.zh, exact: true })
  const directory = new URL(`../../assets/src/mascot/${id}/`, import.meta.url)
  const expected = readdirSync(directory)
    .filter(file => file.endsWith('.png') && !file.endsWith('-ink.png') && !SOURCE_ONLY.has(`mascot/${id}/${file}`))
    .map(file => file.slice(0, -4)).sort()
  await actions.waitFor()
  const actual = await actions.getByRole('button').evaluateAll(buttons => buttons.map(button => button.dataset.action).sort())
  const results = [check(`${name} 的预览只列出本角色的动作`, JSON.stringify(actual) === JSON.stringify(expected), actual.join(', '))]
  const screen = await preview.locator('iframe').elementHandle()
  await page.waitForFunction(frame => frame.contentDocument?.images[0]?.naturalWidth, screen)
  const continuity = await screen.evaluateHandle(frame => {
    const doc = frame.contentDocument
    let gap = false
    const observer = new MutationObserver(() => {
      if (!doc.images[0]?.naturalWidth) gap = true
    })
    observer.observe(doc.body, { childList: true })
    return () => {
      observer.disconnect()
      return !gap && frame.isConnected && frame.contentDocument === doc
    }
  })
  const mismatches = []
  const invalid = []
  for (const key of sample ? [sample] : expected) {
    const label = (copy[`${id}-${key}`] ?? copy[`action-${key}`]).zh
    const atlas = id === 'knitgirl' ? knitFrames[key] : undefined
    const { source, masked, valid } = await play(page, preview, actions.getByRole('button', { name: label, exact: true }), atlas)
    if (id === 'knitgirl' && !valid) invalid.push(label)
    const pressed = await actions.getByRole('button', { pressed: true }).innerText()
    const matches = id === 'crab' ? source.startsWith('data:image/png') && masked
      : id === 'deepy' ? (await page.request.get(source)).headers()['content-type']?.includes('image/svg+xml')
        : (await (await page.request.get(source)).body()).equals(readFileSync(new URL(`${key}.png`, directory)))
    if (pressed !== label || !matches) mismatches.push(label)
    if (key === 'thinking') results.push(check(`${name} 思考时持续托腮，暂停后可继续播放`, await thinkingLoop(page, preview, pause), label))
  }
  results.push(check(`${name} 播放对应的图集`, mismatches.length === 0, `异常 ${JSON.stringify(mismatches)}`))
  if (id === 'knitgirl') {
    results.push(check(`${name} 按图集行列每秒播放 60 帧`, invalid.length === 0, `异常 ${JSON.stringify(invalid)}`))
    const choose = key => actions.locator(`[data-action="${key}"]`)
    await play(page, preview, choose('idle-monocle'))
    await pause.click()
    // Interrupt a paused reading, then change the destination during the book's descent.
    await screen.evaluate(element => {
      element.contentDocument.images[0].getAnimations()[0].currentTime = 1750
    })
    await choose('sleeping').click()
    const release = await screen.evaluate(element => {
      const animation = element.contentDocument.images[0].getAnimations()[0]
      const poses = animation.effect.getKeyframes()
      return poses.map(({ transform }) => {
        const matrix = new DOMMatrixReadOnly(transform)
        return -matrix.m41 / element.width - 12 * matrix.m42 / element.height
      })
    })
    await play(page, preview, choose('idle-tea'))
    results.push(check(`${name} 从暂停的阅读姿势收书，连续切换时播放最后选择的动作`,
      release[0] === 105 && release.at(-1) === 0 && release.every((pose, index) => !index ||
        pose < release[index - 1] && pose >= release[index - 1] - 2) && await choose('idle-tea').getAttribute('aria-pressed') === 'true',
      `收书 ${release[0]} → ${release.at(-1)}，共 ${release.length} 帧`))
  }
  await pause.click()
  const frame = await preview.locator('iframe').elementHandle()
  await page.waitForFunction(element => element.contentDocument.getAnimations().some(animation => animation.playState === 'paused'), frame)
  await play(page, preview, actions.getByRole('button', { pressed: true }))
  results.push(check(`${name} 切换和重播动作时始终保留已解码的画面`, await continuity.evaluate(read => read()), name))
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'detached' })
  results.push(check(`关闭预览后仍选择${name}`, await selected.count() === 1, name))
  return results
}

export function mascotPreviewScenario({ check }) {
  return {
    script: 'greeting',
    prompt: 'hello there',
    async assert({ page, session }) {
      await openSkinSettings(page)
      await page.getByRole('tab', { name: '外观', exact: true }).click()
      const cards = page.getByRole('group', { name: copy.mascotTitle.zh, exact: true })
      const initial = await cards.getByRole('button', { pressed: true }).getAttribute('aria-label')
      const reset = cards.getByRole('button', { name: copy.mascotFollowTheme.zh, exact: true })
      const following = !await reset.count()
      const results = []
      for (const character of characters) {
        results.push(...await checkCharacter(page, cards, character, check))
      }
      if (following) await reset.click()
      else await cards.getByRole('button', { name: initial, exact: true }).click()
      await cards.getByRole('button', { name: initial, exact: true, pressed: true }).waitFor()
      return [
        ...results,
        check('控制台没有异常', session.problems.length === 0, session.problems.slice(0, 3).join(' | ')),
      ]
    },
  }
}
