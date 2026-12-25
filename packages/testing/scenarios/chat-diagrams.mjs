/** Real conversation fences, streamed by the lane's scripted model (D92). */
import copy from '../../client/src/features/chat-diagrams/chat-diagrams.copy.json' with { type: 'json' }
import { dismissOverlays, waitForSkin } from '../dsh-web.mjs'
import { HOST, check } from '../lane.mjs'
import { sendPrompt, waitForTurn } from '../prompt.mjs'
import { MERMAID_CHUNK } from '@dsh-claude-style/contracts/markdown'
import { openSkinSettings, SETTINGS_PAGE } from './settings-route.mjs'

const IMAGE = 'img[alt][src^="data:image/svg+xml"]'
const FAILURE = copy.failure.zh
const drawings = answer => answer.locator(IMAGE).filter({ visible: true })
const TABLE = ['会话', '---', '未读'].map(value => `|${Array(18).fill(value).join('|')}|`).join('\n')
const CODE = 'const unread = state[sessionId]'
const BADGE = 'flowchart TD\n  badge[未读角标] --> project[项目会话] & task[任务子会话]'
const DISPATCH = `sequenceDiagram
  participant D as 派单方
  participant O as 协调方
  participant W as 执行方
  D->>O: 提交目标
  O->>W: 分配任务
  W-->>O: 验证结果
  O-->>D: 汇总回复`
const MESSAGES = ['派单方 → 协调方：提交目标', '协调方 → 执行方：分配任务', '执行方 → 协调方：验证结果', '协调方 → 派单方：汇总回复']
const REJECTED = [
  'flowchart LR\n  A[未闭合',
  'flowchart LR\n  A & B & C & D & E & F & G & H & I --> J & K & L & M & N & O & P & Q & R',
  'flowchart LR\n  A["<script>window.diagramExecuted=true</script>"]',
  'flowchart LR\n  A["<img src=https://diagram.invalid/image>"]',
  'flowchart LR\n  A --> B\n  click B "https://diagram.invalid/link"',
  'flowchart LR; A --> B; click B "/private"',
  'flowchart LR\n  %%{init: {"themeCSS":"body {visibility:hidden}"}}%%\n  A --> B',
]
const fence = source => `\`\`\`mermaid\n${source}\n\`\`\`\n\n`
const button = (root, name) => root.getByRole('button', { name, exact: true })
const engineLoads = page => page.evaluate(name => performance.getEntriesByType('resource').filter(entry => entry.name.includes(name)).length, MERMAID_CHUNK)

async function toggle(page) {
  await openSkinSettings(page)
  const settings = page.locator(SETTINGS_PAGE)
  await settings.getByRole('tab', { name: '对话' }).click()
  await settings.getByRole('switch', { name: copy.diagramsTitle.zh }).click()
  await page.keyboard.press('Escape')
  await settings.waitFor({ state: 'hidden' })
}

async function readTable(answer) {
  const cell = answer.getByRole('cell').last()
  await cell.scrollIntoViewIfNeeded()
  return cell.evaluate(async element => {
    const selection = window.getSelection()
    selection.selectAllChildren(element)
    // Reset the lane browser's clipboard so a failed second copy cannot read the first cell's value.
    await navigator.clipboard.writeText('')
    const copied = document.execCommand('copy') && (await navigator.clipboard.readText()).trim() === '未读'
    selection.removeAllRanges()
    const style = getComputedStyle(element)
    let box = element.closest('table')
    while (box && !['auto', 'scroll'].includes(getComputedStyle(box).overflowX)) box = box.parentElement
    return { copied, scrolled: box?.scrollLeft > 0, size: style.fontSize, color: style.color, border: style.borderBottom }
  })
}

async function inspectDiagram(image) {
  await image.decode()
  const xml = decodeURIComponent(image.src.slice(image.src.indexOf(',') + 1))
  const svg = new DOMParser().parseFromString(xml, 'image/svg+xml')
  const recipient = svg.querySelector('[data-current] text.actor')?.textContent
  const message = svg.querySelector('.messageText[data-current]')?.textContent
  const arrow = svg.querySelector('[data-et="message"][data-current]')
  return {
    src: image.src,
    label: `${recipient}：${message}`,
    arrow: arrow?.getAttribute('data-to'),
    text: [...svg.querySelectorAll('text')].map(node => node.textContent.trim()).join(' '),
    sizes: [...svg.querySelectorAll('text.actor, text.messageText')].map(text => text.style.fontSize),
  }
}

async function diagrams(answer) {
  const images = drawings(answer)
  await images.nth(1).waitFor()
  return Promise.all((await images.all()).map(async image => (await image.evaluate(inspectDiagram)).text))
}

async function walkSteps(answer) {
  const images = drawings(answer)
  const original = await images.first().getAttribute('src')
  const frames = []
  const checks = []
  for (const [index, message] of MESSAGES.entries()) {
    const count = `${index + 1} / ${MESSAGES.length}`
    const text = await answer.innerText()
    const current = await images.last().evaluate(inspectDiagram)
    checks.push(check(`教学时序图 ${count} ${message}`, text.includes(count) && text.includes(message) &&
      message.endsWith(current.label) && current.arrow === ['O', 'W', 'O', 'D'][index] &&
      !frames.includes(current.src) && await images.first().getAttribute('src') === original, current.label))
    frames.push(current.src)
    await button(answer, index === MESSAGES.length - 1 ? copy.restart.zh : copy.next.zh).click()
  }
  checks.push(check('从头看恢复第一条消息和对应图示', (await answer.innerText()).includes(MESSAGES[0]) &&
    await images.last().getAttribute('src') === frames[0]))
  return checks
}

async function readSource(answer) {
  const open = button(answer, copy.source.zh).first()
  await open.scrollIntoViewIfNeeded()
  await open.press('Enter')
  const source = answer.locator('pre code').filter({ hasText: 'flowchart TD' })
  const same = (await source.innerText()).trim() === BADGE && await drawings(answer).count() === 2
  await button(answer, copy.hide.zh).press('Enter')
  const returned = await open.evaluate(element => document.activeElement === element && element.getBoundingClientRect().bottom > 0 && element.getBoundingClientRect().top < innerHeight)
  return check('键盘展开原图下的完整图源，收起后焦点仍在可见入口', same && returned && !await source.isVisible())
}

export function chatDiagramsScenario() {
  // The model boundary sees each conversation request, including an unintended extra turn.
  let turns = 0
  const reply = (...pieces) => ({ text: { *[Symbol.iterator]() { turns += 1; yield* pieces } } })
  return {
    script: {
      conversation: [
        reply(TABLE),
        reply('两类会话共用角标。\n\n```mermaid\nflowchart TD\n', '  badge[未读角标] --> ', 'project[项目会话] & task[任务子会话]\n```\n\n',
          `${TABLE}\n\n\`\`\`js\n${CODE}\n\`\`\`\n\n`, `\`\`\`mermaid steps\n${DISPATCH}\n\`\`\`\n\n`, '结果沿原路返回。'),
        reply(REJECTED.map(fence).join(''), fence('flowchart LR\n  A["Click Login"] --> B["Show details"] --> C["Data: 42"] --> D["Ready; click Login"]'),
          fence('sequenceDiagram\n  Client->>Server: Link account'), '其余消息可读。'),
      ],
      auxiliary: { text: ['会话与派单'] },
    },
    prompt: '仅列出会话状态表。',
    delayMs: 500,
    viewport: { width: 1280, height: 1000, locale: 'zh-CN' },
    async assert({ page, session, notes }) {
      const checks = []
      const answers = page.locator(HOST.answerRow)
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin })
      const plain = await readTable(answers.first())
      const idle = await engineLoads(page)
      const start = performance.now()
      await sendPrompt(page, '用图说明角标复用和派单步骤，保留表格和代码。')
      const mixed = answers.filter({ hasText: '两类会话共用角标。' })
      const images = drawings(mixed)
      const streaming = await page.waitForFunction(([selector, image, failure]) => {
        const source = [...document.querySelectorAll('pre')].find(node => node.innerText.includes('未读角标'))
        if (!source || !document.querySelector(selector)) return false
        return { premature: !!document.querySelector(image), error: document.body.innerText.includes(failure) }
      }, [HOST.streaming, IMAGE, FAILURE])
      const partial = await streaming.jsonValue()
      checks.push(check('分段输出时保留原文，无图示或报错', !partial.premature && !partial.error && await engineLoads(page) === 0, JSON.stringify(partial)))
      await waitForTurn(page)
      const settled = performance.now()
      const labels = await diagrams(mixed)
      notes.turnMs = Math.round(settled - start)
      notes.renderAfterTurnMs = Math.round(performance.now() - settled)
      const loaded = await engineLoads(page)
      const table = await readTable(mixed)
      await toggle(page)
      await mixed.locator('pre').filter({ hasText: 'flowchart TD' }).waitFor()
      const disabled = await readTable(mixed)
      checks.push(check('图示开关两侧保留宽表的字号、颜色、边线、滚动和复制', table.scrolled && table.copied &&
        [disabled, plain].every(sample => JSON.stringify(sample) === JSON.stringify(table)) && await images.count() === 0,
      JSON.stringify({ plain, table, disabled })))
      await toggle(page)
      await diagrams(mixed)
      checks.push(check('正文中两张图各显示一次，仅普通代码保留源码', labels.length === 2 &&
        ['未读角标', '项目会话', '任务子会话'].every(label => labels[0].includes(label)) && labels[1].includes('汇总回复') &&
        await button(mixed, copy.next.zh).count() === 1 && (await mixed.locator('pre code').innerText()).trim() === CODE &&
        (await mixed.innerText()).includes('结果沿原路返回。'), JSON.stringify(labels)))
      const before = turns
      checks.push(...await walkSteps(mixed), await readSource(mixed))
      const zoom = button(mixed, copy.zoom.zh).first()
      await zoom.click()
      await button(page, copy.close.zh).click()
      checks.push(check('退出放大回到原回复，阅读操作没有请求模型', await zoom.isVisible() && before === 2 && turns === before, `turns=${turns}`))

      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForSkin(page)
      if (!await dismissOverlays(page)) throw new Error('chatDiagrams: reload left a dialog open')
      const replay = await diagrams(mixed)
      checks.push(check('重开会话保留原图的参与方和消息', JSON.stringify(replay) === JSON.stringify(labels), JSON.stringify(replay)))
      // Mirror the host theme presenter's content-size change on the same page.
      const initialHeight = await images.first().evaluate(image => image.naturalHeight)
      const previousSequence = await images.last().getAttribute('src')
      await page.evaluate(() => document.body.style.setProperty('--dsh-content-font-size', '20px'))
      await page.waitForFunction(previous => [...document.images].some(image => image.src.startsWith('data:image/svg+xml') &&
        image.src !== previous && decodeURIComponent(image.src).includes('汇总回复')), previousSequence)
      const larger = await diagrams(mixed)
      const { sizes } = await images.last().evaluate(inspectDiagram)
      checks.push(check('放大正文后流程图、时序图参与方和消息随之放大', larger[0] === labels[0] &&
        await images.first().evaluate(image => image.naturalHeight) > initialHeight && sizes.length === 7 && sizes.every(size => size === '20px'), JSON.stringify(sizes)))

      let external = 0
      await page.route('https://diagram.invalid/**', route => { external += 1; return route.abort() })
      await sendPrompt(page, '检查无效图源与正常图示能否共存。')
      const errors = answers.filter({ hasText: '其余消息可读。' })
      await errors.waitFor()
      await waitForTurn(page)
      await errors.getByText(FAILURE, { exact: true }).nth(REJECTED.length - 1).waitFor()
      const safe = await diagrams(errors)
      checks.push(check('英文标签和消息中的指令词按正文显示', ['Click Login', 'Data: 42', 'Ready; click Login'].every(label => safe[0].includes(label)) &&
        safe[1].includes('Link account'), JSON.stringify(safe)))
      const sources = (await errors.locator('pre code').allInnerTexts()).map(text => text.trim())
      checks.push(check('语法、超限和不安全输入逐块提示并保留原文，邻图与正文可读', JSON.stringify(sources) === JSON.stringify(REJECTED) &&
        await errors.getByText(FAILURE, { exact: true }).count() === REJECTED.length && await errors.getByText('其余消息可读。').isVisible(), `sources=${sources.length}`))
      checks.push(check('图源没有执行脚本、生成外链或发起外部请求', !await page.evaluate(() => window.diagramExecuted) &&
        await errors.getByRole('link').count() === 0 && external === 0, `external=${external}`))
      const subsequent = await engineLoads(page)
      checks.push(check('纯表格不加载引擎，混合回复与历史页的后续图每页只加载一次', idle === 0 && loaded === 1 && subsequent === 1,
        JSON.stringify({ idle, loaded, subsequent, ...notes })))
      checks.push(check('控制台没有异常', session.problems.length === 0, session.problems.slice(0, 3).join(' | ')))
      return checks
    },
  }
}
