import fs from 'node:fs'
import path from 'node:path'
import { FLOW_KIND_ATTRIBUTE, PROCESS_ACTIVITY_SELECTOR, PROCESS_CONTENT_SELECTOR, ROW_PHASE_ATTRIBUTE, TOOL_CALL_KIND } from '@dsh-claude-style/contracts/dom'
import copy from '../../client/src/features/chat-files/chat-files.copy.json' with { type: 'json' }
import { HOST } from '../lane.mjs'
import { openSkinSettings, SETTINGS_PAGE } from './settings-route.mjs'
import layout from '../../client/src/features/process-column/process-column.copy.json' with { type: 'json' }
import settings from '../../client/src/features/settings/settings.copy.json' with { type: 'json' }

const read = file_path => ({ tool: { name: 'read', input: { file_path } } })
const edit = (file_path, lines) => ({ tool: { name: 'edit', input: {
  file_path, old_string: 'end', new_string: [...lines, 'end'].join('\n'),
} } })
const first = 'left/index.ts'
const second = 'right/index.ts'

/** Real file calls, with the model service alone scripted (D92). */
export function fileRunsScenario({ check }) {
  const localeOf = page => page.evaluate(() => document.documentElement.lang.startsWith('zh') ? 'zh' : 'en')
  const editButton = async page => page.getByRole('button', { name: copy.fileRunEdits[await localeOf(page)].replace('{count}', '2') })
  async function chooseLayout(page, choice) {
    const locale = await localeOf(page)
    await openSkinSettings(page)
    const sheet = page.locator(SETTINGS_PAGE)
    await sheet.getByText(settings.tabConversation[locale], { exact: true }).first().click({ timeout: 8000 })
    const button = sheet.getByRole('button', { name: choice[locale], exact: true })
    await button.click({ timeout: 8000 })
    await button.and(page.locator('[aria-pressed="true"]')).waitFor({ timeout: 8000 })
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'hidden', timeout: 8000 })
  }
  return {
    script: {
      conversation: [read(first), read(second), edit(first, ['one', 'two', 'three', 'four']),
        { ...edit(second, ['five', 'six', 'seven']), holdMs: 3500 }, { ...edit(second, ['eight']), holdMs: 3500 },
        { ...read(first), holdMs: 1000 }, read('missing.ts'), { text: ['Done.'] }],
      auxiliary: { text: ['File operations'] },
    },
    prompt: 'Update the two entry points',
    async beforeSend({ home, page }) {
      // The shell can replace a dialog opened before the lane workspace loads.
      await page.getByText('lane-workspace', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15000 })
      await chooseLayout(page, layout.processRowsColumn)
      for (const name of [first, second]) {
        const file = path.join(home, 'workspace', name)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, 'begin\nend\n')
      }
    },
    async duringTurn({ page, notes }) {
      const single = page.getByRole('button').filter({ hasText: '+4' }).first()
      await single.click({ timeout: 15000 })
      const link = await page.getByRole('button', { name: /left[\\/]index\.ts$/ }).first().elementHandle({ timeout: 8000 })
      await link.focus()
      const toggle = await editButton(page)
      await toggle.waitFor({ timeout: 15000 })
      notes.focusBeforeTabs = await link.evaluate(node => node.isConnected && node === document.activeElement && node.closest('[role="tabpanel"]') !== null)
      await link.dispose()
      notes.firstPair = (await toggle.innerText()).includes('+7')
      const tab = page.getByRole('tab', { name: /right/ })
      await tab.click()
      await page.getByRole('tabpanel').getByText('eight', { exact: true }).waitFor({ timeout: 10000 })
      notes.focus = await tab.evaluate(button => button === document.activeElement && button.getAttribute('aria-selected') === 'true')
    },
    async assert({ page, notes }) {
      const header = page.locator(PROCESS_ACTIVITY_SELECTOR).first()
      const turn = page.locator(HOST.turnProcess).first()
      const locale = await localeOf(page)
      const readLabel = copy.fileRunReads[locale].replace('{count}', '2')
      const editLabel = copy.fileRunEdits[locale].replace('{count}', '2')
      const reveal = async () => {
        if (!await header.isVisible() && await turn.isVisible() && await turn.isEnabled()) await turn.click()
        if (await header.isVisible() && await header.getAttribute('aria-expanded') === 'false') await header.click()
      }
      await reveal()
      const calls = page.locator(`${PROCESS_CONTENT_SELECTOR} > [${FLOW_KIND_ATTRIBUTE}="${TOOL_CALL_KIND}"]`)
      await calls.first().waitFor({ state: 'visible' })
      const visible = calls.filter({ visible: true })
      const rows = await visible.allInnerTexts()
      const checks = [
        check('seven calls retain their seats, with two runs and two single rows', await calls.count() === 7 && rows.length === 4),
        check('the first edit keeps focus when the tabs appear', notes.focusBeforeTabs),
        check('the first two edits add seven lines and the next edit keeps tab focus', notes.firstPair && notes.focus),
        check('reads and edits stay separate and the failed read remains visible', rows[0]?.includes(readLabel) && rows[1]?.includes(editLabel) && await visible.last().locator(`[${ROW_PHASE_ATTRIBUTE}="error"]`).isVisible()),
      ]
      if (checks.some(item => !item.ok)) return checks
      const reads = visible.first()
      const edits = visible.nth(1)
      await reads.getByRole('button', { name: readLabel }).click()
      await reads.getByText(first, { exact: true }).first().click()
      checks.push(check('the first read retains its original content', (await reads.innerText()).includes('begin')))
      const toggle = await editButton(page)
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
      const tabs = edits.getByRole('tab')
      const panel = edits.getByRole('tabpanel')
      checks.push(check('the edit summary counts applied changes', rows[1].includes('+8') && /[-−]0/.test(rows[1])))
      await tabs.first().press('Home')
      const content = await panel.innerText()
      checks.push(check('the first file has its own patch', await tabs.count() === 2 && content.includes('four')))
      checks.push(check('the file has a readable duration', /\d+\s*(?:ms|毫秒|秒|s)/u.test(content) && !content.includes('duration.')))
      await tabs.first().press('ArrowRight')
      const other = await panel.innerText()
      checks.push(check('the other same-name file keeps both patches', other.includes('seven') && other.includes('eight') && !other.includes('four')))
      await toggle.click()
      await toggle.click()
      checks.push(check('the selected file survives closing the summary', await tabs.last().getAttribute('aria-selected') === 'true'))
      await page.reload()
      await calls.first().waitFor({ state: 'attached', timeout: 15000 })
      await reveal()
      await toggle.waitFor({ state: 'visible', timeout: 10000 })
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
      checks.push(check('history replay retains the applied patch', (await panel.innerText()).includes('four') && await visible.count() === 4))
      await chooseLayout(page, layout.processRowsFlat)
      await calls.first().getByText(first, { exact: true }).waitFor({ state: 'attached', timeout: 8000 })
      checks.push(check('flat layout restores the original file seats', await visible.count() === 3 && !(await calls.allInnerTexts()).some(text => text.includes(editLabel))))
      return checks
    },
  }
}
