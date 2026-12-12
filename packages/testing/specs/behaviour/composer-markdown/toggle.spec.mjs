/**
 * @capability composer-markdown
 * @features composer-markdown
 * @risk Moving the caret reformats a plain draft, or toggling the preview loses the reader's line breaks and list numbers.
 */
import { host, spec, surface } from '../../fixtures/behaviour.mjs'

const INPUT = host('composer.input')
const BLOCK = surface('composer-markdown.block')
const MARK = surface.attribute('composer-markdown.card')
const LINES = ['# 周报', '7. **正文**', '12. 能量 $E=mc^2$']

export default spec({ page: 'composer' }, ({ test }) => {
  test('a draft stays plain until preview is enabled and returns intact when disabled', async t => {
    const input = t.page.locator(INPUT)
    await input.evaluate((editor, { lines, attribute }) => {
      const paragraph = document.createElement('p')
      for (const line of lines) {
        if (paragraph.childNodes.length) paragraph.append(document.createElement('br'))
        const span = document.createElement('span')
        span.setAttribute(attribute, 'true')
        span.textContent = line
        paragraph.append(span)
      }
      editor.replaceChildren(paragraph)
    }, { lines: LINES, attribute: host.attribute('composer.line-text') })
    await t.settle()
    const plain = async () => {
      t.expectThat.absent(await t.read.attribute(host('composer.card'), MARK), 'the card has no preview line rules')
      t.expectThat.absent(await t.read.count(BLOCK), 'the preview layer draws no blocks')
      t.expectThat.equal(await t.read.text(INPUT), LINES.join('\n'), 'all source lines keep their own numbers and markup')
    }
    await plain()
    await t.prefs({ composerMarkdown: true })
    await t.page.locator(`${BLOCK} h1`).waitFor()
    t.expectThat.equal(await t.read.text(`${BLOCK} h1`), '周报', 'the existing draft renders immediately')
    await t.prefs({ composerMarkdown: false })
    await plain()
    await input.focus()
    await t.page.keyboard.press('ArrowDown')
    await input.blur()
    await t.settle()
    await plain()
  })
})
