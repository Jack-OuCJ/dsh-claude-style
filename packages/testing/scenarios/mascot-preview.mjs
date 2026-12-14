import { readdirSync, readFileSync } from 'node:fs'
import copy from '../../client/src/features/mascot/mascot.copy.json' with { type: 'json' }
import { openSkinSettings } from './settings-route.mjs'

const directory = new URL('../../assets/src/mascot/claudegirl/', import.meta.url)

async function play(page, preview, button) {
  const label = await button.innerText()
  await button.click()
  const frame = await preview.getByTitle(label, { exact: true }).elementHandle()
  // A decoded strip must advance beyond its first frame, including after a replay.
  await page.waitForFunction(element => {
    const image = element.contentDocument?.images[0]
    return image?.naturalWidth && image.getAnimations()[0]?.playState === 'running'
      && new DOMMatrixReadOnly(getComputedStyle(image).transform).m41 !== 0
  }, frame)
  return frame.evaluate(element => element.contentDocument.images[0].currentSrc)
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

export function mascotPreviewScenario({ check }) {
  return {
    script: 'greeting',
    prompt: 'hello there',
    async assert({ page, session }) {
      await openSkinSettings(page)
      await page.getByRole('tab', { name: '外观', exact: true }).click()
      const cards = page.getByRole('group', { name: copy.mascotTitle.zh, exact: true })
      const selected = cards.getByRole('button', { pressed: true })
      const initial = await selected.getAttribute('aria-label')
      await page.getByRole('button', { name: copy.mascotPreview.zh, exact: true }).click()
      const preview = page.getByRole('dialog', { name: copy.mascotPreviewTitle.zh })
      const actions = preview.getByRole('group')
      const pause = preview.getByRole('button', { name: copy.mascotPause.zh, exact: true })
      const expected = readdirSync(directory).filter(file => file.endsWith('.png'))
      const mismatches = []
      let holdsChin = false
      for (const file of expected) {
        const label = copy[`action-${file.slice(0, -4)}`].zh
        const source = await play(page, preview, actions.getByRole('button', { name: label, exact: true }))
        const bytes = await (await page.request.get(source)).body()
        const pressed = await actions.getByRole('button', { pressed: true }).innerText()
        if (pressed !== label || !bytes.equals(readFileSync(new URL(file, directory)))) mismatches.push(label)
        if (file === 'thinking.png') holdsChin = await thinkingLoop(page, preview, pause)
      }
      await pause.click()
      const frame = await preview.locator('iframe').elementHandle()
      await page.waitForFunction(element => element.contentDocument.images[0].getAnimations()[0].playState === 'paused', frame)
      await play(page, preview, actions.getByRole('button', { pressed: true }))
      await page.keyboard.press('Escape')
      await preview.waitFor({ state: 'detached' })
      return [
        check('每个动作播放对应的图集', mismatches.length === 0, `${expected.length} 项，异常 ${JSON.stringify(mismatches)}`),
        check('思考预览持续托腮，暂停后可继续播放', holdsChin, copy['action-thinking'].zh),
        check('关闭预览后保留原来的吉祥物', await selected.getAttribute('aria-label') === initial, initial),
        check('控制台没有异常', session.problems.length === 0, session.problems.slice(0, 3).join(' | ')),
      ]
    },
  }
}
