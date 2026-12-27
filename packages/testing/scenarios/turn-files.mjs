import fs from 'node:fs'
import path from 'node:path'
import {
  CHANGE_HEADER_SELECTOR, CHANGE_PATH_SELECTOR, CHANGE_ROW_SELECTOR, CHANGES_CARD_SELECTOR, FILE_PREVIEW_SELECTOR,
  FILE_TOGGLE_SELECTOR, MORE_FILE_SELECTOR, OPEN_APPLICATION_SELECTOR, OPEN_FILE_SELECTOR, PRESENTED_DESCRIPTION_SELECTOR,
  PRESENTED_FILE_SELECTOR, PRESENTED_GROUP_SELECTOR, SINGLE_FILE_SELECTOR, TURN_TAIL_SELECTOR,
} from '@dsh-claude-style/contracts/dom'
import { sendPrompt } from '../prompt.mjs'
import copy from '../../client/src/features/turn-files/turn-files.copy.json' with { type: 'json' }

/** The same file enters review and delivery through real tools. No desktop
 * association is required on the CI host (D92). */
export function turnFilesScenario({ check }) {
  const entry = 'summary.html'
  const files = [entry, 'one/index.ts', 'two/index.ts', 'package.json', 'guide.md']
  const present = files => ({ tool: { name: 'present', input: { files } } })
  const write = (file_path, content) => ({ tool: { name: 'write', input: { file_path, content } } })
  const final = '<p>Final</p>\n'
  const draft = final + '<p>Draft</p>\n'
  return {
    prompt: 'Update the summary and deliver the project files',
    script: {
      conversation: [
        write(entry, final),
        present(files.map(path => ({ path }))),
        present([{ path: entry, description: 'Project summary' }]),
        { text: ['Done.'] },
        write(files[1], draft + 'added\n'),
        write(files[2], final),
        { text: ['Both entries updated.'] },
      ],
      auxiliary: { text: ['Project summary'] },
    },
    async beforeSend({ home }) {
      for (const name of files) {
        const file = path.join(home, 'workspace', name)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, draft)
      }
    },
    async assert({ page }) {
      const tail = page.locator(TURN_TAIL_SELECTOR).filter({ has: page.locator(PRESENTED_GROUP_SELECTOR) })
      const card = tail.locator(CHANGES_CARD_SELECTOR)
      const review = card.locator(CHANGE_HEADER_SELECTOR)
      const group = tail.locator(PRESENTED_GROUP_SELECTOR)
      const rows = group.locator(PRESENTED_FILE_SELECTOR)
      await review.waitFor()
      const text = await review.innerText()
      const single = await card.evaluate((node, selector) => node.matches(selector), SINGLE_FILE_SELECTOR)
      const described = await review.getAttribute('aria-describedby') === await card.locator(CHANGE_PATH_SELECTOR).getAttribute('id')
      const previews = rows.locator(FILE_PREVIEW_SELECTOR)
      const toggle = group.locator('..').locator(FILE_TOGGLE_SELECTOR)
      const collapsed = await rows.count()
      await toggle.click()
      const titles = await previews.evaluateAll(nodes => nodes.map(node => node.title.replaceAll('\\', '/')))
      const boxes = await rows.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
      const icons = await rows.evaluateAll(nodes => nodes.map(node => [...node.querySelectorAll('svg')].filter(svg => svg.checkVisibility() && svg.getAttribute('viewBox') === '0 0 36 40').length))
      await toggle.click()
      const checks = [
        check('删除一行仅显示有效统计', single && described && text.includes(entry) && text.includes('−1') && !text.includes('+0'), text),
        check('同一文件的预览按钮和最新说明独立保留', titles[0]?.endsWith(entry) && await rows.first().locator(PRESENTED_DESCRIPTION_SELECTOR).innerText() === 'Project summary'),
        check('展开保留顺序和同名路径，收起恢复四行', collapsed === 4 && titles.length === files.length && files.every((name, i) => titles[i].endsWith(name)) && await rows.count() === collapsed),
        check('交付文件单列排列，每行一个折角图标', boxes.every((box, i) => i === 0 || box.top >= boxes[i - 1].bottom) && icons.every(count => count === 1)),
      ]
      // Hosts without an association can offer just a reveal button, or no controls.
      const actions = rows.first().getByRole('button')
      if (await actions.count() > 1) {
        const primary = rows.first().locator(OPEN_FILE_SELECTOR)
        await primary.filter({ visible: true }).waitFor()
        await page.waitForFunction(selector => !document.querySelector(selector)?.disabled, OPEN_FILE_SELECTOR)
        // Reveal is always enabled in a file menu. A failed lookup adds a
        // disabled notice; only an actual association adds another action.
        let application = false
        if (await actions.count() > 2) {
          const more = rows.first().locator(MORE_FILE_SELECTOR)
          await more.click()
          const menu = page.getByRole('menu')
          await menu.waitFor()
          const enabled = await menu.getByRole('menuitem', { disabled: false }).count()
          application = enabled > 1
          checks.push(check('文件菜单保留定位和可用应用', enabled > 0 && await more.isEnabled()))
          await page.keyboard.press('Escape')
          await menu.waitFor({ state: 'hidden' })
        }
        const icon = await primary.locator(OPEN_APPLICATION_SELECTOR).count()
        const locale = await page.evaluate(() => document.documentElement.lang.startsWith('zh') ? 'zh' : 'en')
        checks.push(check('应用与定位使用各自的按钮语义', icon === Number(application) && (await primary.innerText()).includes(copy.open[locale]) === application))
      }
      await sendPrompt(page, 'Update the two entry points')
      const changes = page.locator(CHANGES_CARD_SELECTOR).last().locator(CHANGE_ROW_SELECTOR)
      await changes.nth(1).waitFor()
      const labels = await changes.allInnerTexts()
      checks.push(check('同名改动逐行保留路径和有效统计', labels.length === 2 && labels[0].includes(files[1]) && labels[0].includes('+1') &&
        labels[1].includes(files[2]) && labels[1].includes('−1') && labels.every(label => !/[+−-]0\b/.test(label)), labels.join(' / ')))
      return checks
    },
  }
}
