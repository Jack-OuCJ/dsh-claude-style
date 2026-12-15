/** One real answer, read through the Appearance choices and after a reload (D92). */
import { isDeepStrictEqual } from 'node:util'
import copy from '../../client/src/features/settings/settings.copy.json' with { type: 'json' }
import { dismissOverlays, waitForSkin } from '../dsh-web.mjs'
import { HOST, check } from '../lane.mjs'
import { surfaceAttribute, surfaceSelector } from '../surface.mjs'
import { openSkinSettings, SETTINGS_PAGE } from './settings-route.mjs'

const PROSE_SIZE = 16
const CODE_SIZE = 13
const CODE_FACE = 'Maple Mono'
const COMMAND = 'npm run dev -- --host localhost'
const WIDE_TABLE = ['环境', '---', '开发'].map(cell => `|${Array(15).fill(cell).join('|')}|`).join('\n')
const LINKS = {
  指南: 'https://example.org/guide', GitHub: 'https://github.com/nodejs/node',
  入口: './main.ts#L12', 样式: './layout.css#L6-L17', 组件: '/demo/Panel.tsx#L300-L355',
  截图: './preview.png', 手册: './guide.pdf', 说明: './README.md', 数据: './data.xyz',
}
const ANSWER = [
  '## 本地预览\n\n使用 **Node.js** 运行 `npm run dev`。\n\n',
  Object.entries(LINKS).map(([label, href]) => `[${label}](${href})`).join(' · ') + '\n\n',
  '### 准备工作\n\n1. 安装项目依赖。\n2. 选择环境。\n   - 开发\n   - 预览\n\n',
  '检查端口：\n\n| 环境 | 命令 | 端口 |\n| :--- | :---: | ---: |\n| 开发 | dev | 5173 |\n| 预览 | preview | 4173 |\n\n',
  `\`\`\`bash\n${COMMAND}\n\`\`\`\n\n`,
  `\`\`\`ts\nconst path = "${'identifier'.repeat(32)}index.ts"\nconsole.log(path)\n\`\`\`\n\n`,
  `${WIDE_TABLE}\n`,
]

// The control reflects a pending choice before the host commits it. Wait
// for the write to finish so an immediate reload cannot cancel the request.
async function save(page, key, action) {
  const [response] = await Promise.all([
    page.waitForResponse(res => res.request().method() === 'POST' && res.request().postData()?.includes(key)),
    action(),
  ])
  if (!response.ok() || !(await response.json()).result.ok) throw new Error(`The host refused ${key}`)
}

async function appearance(page) {
  await openSkinSettings(page)
  const settings = page.locator(SETTINGS_PAGE)
  const named = (role, label, options = {}) => settings.getByRole(role, { name: label.zh, exact: true, ...options })
    .or(settings.getByRole(role, { name: label.en, exact: true, ...options }))
  await named('tab', copy.tabAppearance).click()
  return { settings, named }
}

async function chooseFaces(page) {
  // A lane patch on the skin namespace would lock its settings on the host.
  const { settings } = await appearance(page)
  for (const [role, key, family] of [['code', 'fontCode', CODE_FACE], ['ui', 'fontUi', 'Georgia']]) {
    await settings.locator(`${surfaceSelector('typeface.card')}[${surfaceAttribute('typeface.role-attr')}="${role}"]`).click()
    const input = page.getByPlaceholder(copy.typefaceSearchPlaceholder.zh).or(page.getByPlaceholder(copy.typefaceSearchPlaceholder.en))
    await input.fill(family)
    await save(page, key, () => input.press('Enter'))
    await page.keyboard.press('Escape')
    await input.waitFor({ state: 'hidden' })
  }
  await page.keyboard.press('Escape')
  await settings.waitFor({ state: 'hidden' })
}

async function changeStyle(page, current, next) {
  const { settings, named } = await appearance(page)
  await named('button', current, { pressed: true }).waitFor()
  const samples = await settings.locator(surfaceSelector('typeface.sample')).evaluateAll(elements => elements.map(element => {
    const { fontFamily, fontSize, lineHeight } = getComputedStyle(element)
    return { fontFamily, fontSize, lineHeight }
  }))
  await save(page, 'chatStyle', () => named('button', next, { pressed: false }).click())
  await named('button', next, { pressed: true }).waitFor()
  await page.keyboard.press('Escape')
  await settings.waitFor({ state: 'hidden' })
  return samples
}

async function readAnswer(page) {
  const answer = page.locator(HOST.answerRow)
  await answer.locator('pre code').nth(1).waitFor()
  return answer.evaluate(async root => {
    await document.fonts.ready
    const box = element => element.getBoundingClientRect()
    const gap = (first, next) => box(next).top - box(first).bottom
    const [paragraph, following] = root.querySelectorAll('p')
    const heading = root.querySelector('h3')
    const list = root.querySelector('ol')
    const [first, second] = list.children
    const table = root.querySelector('table')
    const cells = [...table.rows[1].cells].map(cell => getComputedStyle(cell))
    const command = root.querySelector('pre code')
    const block = command.closest('div:has(button)')
    const style = getComputedStyle(paragraph)
    return {
      family: style.fontFamily, size: parseFloat(style.fontSize), line: parseFloat(style.lineHeight),
      paragraphGap: gap(paragraph, following), beforeHeading: gap(following, heading), afterHeading: gap(heading, list),
      linkIcons: [...following.querySelectorAll('a[href] > svg, button > svg')]
        .filter(icon => box(icon).width > 0).map(icon => icon.parentElement.textContent),
      headingFamily: getComputedStyle(heading).fontFamily, tracking: getComputedStyle(heading).letterSpacing,
      list: {
        outside: getComputedStyle(first).listStylePosition === 'outside',
        indented: box(first).left > box(paragraph).left && box(second.querySelector('li')).left > box(second).left,
        itemGap: gap(first, second), after: gap(list, list.nextElementSibling),
      },
      table: {
        frame: parseFloat(getComputedStyle(table.parentElement).borderLeftWidth),
        left: parseFloat(cells[0].paddingLeft), right: parseFloat(cells.at(-1).paddingRight),
        aligned: cells.map(cell => cell.textAlign).join(','),
        sameSize: cells.every(cell => cell.fontSize === style.fontSize),
        dividers: [...table.rows].map(row => {
          const cell = getComputedStyle(row.cells[0])
          return { style: cell.borderBottomStyle, width: cell.borderBottomWidth, color: cell.borderBottomColor }
        }),
      },
      inline: parseFloat(getComputedStyle(paragraph.querySelector('code')).fontSize),
      code: {
        size: parseFloat(getComputedStyle(command).fontSize), family: getComputedStyle(command).fontFamily,
        compact: box(block).width < box(paragraph).width, language: block.innerText.includes('bash'),
      },
    }
  })
}

async function exerciseCode(page) {
  const answer = page.locator(HOST.answerRow)
  // Highlighting replaces the plain code after the turn has finished streaming.
  await page.waitForFunction(selector => {
    const tokens = document.querySelector(selector).querySelector('pre code').querySelectorAll('span:not(:has(span))')
    return new Set([...tokens].map(token => getComputedStyle(token).color)).size > 1
  }, HOST.answerRow)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin })
  await answer.getByRole('button', { name: /^(复制|Copy)$/ }).first().click()
  // Keep clipboard contents in the page; only the comparison leaves it.
  const copied = await page.evaluate(async command => (await navigator.clipboard.readText()).trim() === command, COMMAND)
  const wrap = answer.getByRole('button', { name: /换行|wrap/i }).last()
  if (await wrap.getAttribute('aria-pressed') === 'true') await wrap.click()
  await wrap.and(page.getByRole('button', { pressed: false })).waitFor()
  return copied
}

function readOverflow(page) {
  return page.locator(HOST.answerRow).evaluate(root => {
    const scrollsInside = element => {
      for (let node = element; node !== root; node = node.parentElement) {
        if (node.scrollWidth > node.clientWidth && ['auto', 'scroll'].includes(getComputedStyle(node).overflowX)) return true
      }
      return false
    }
    const prose = root.querySelector('p').parentElement
    return {
      table: scrollsInside(root.querySelectorAll('table')[1]),
      code: scrollsInside(root.querySelectorAll('pre')[1]),
      contained: prose.scrollWidth <= prose.clientWidth,
    }
  })
}

export function chatTypographyScenario() {
  return {
    script: { conversation: [{ thinking: ['Check ports and commands.'], text: ANSWER }], auxiliary: { text: ['Local preview'] } },
    prompt: '如何预览项目？',
    viewport: { width: 1280, height: 1000 },
    patch: [
      '- id: ui-theme', '  config:', `    fontSize: ${PROSE_SIZE}`, `    codeFontSize: ${CODE_SIZE}`,
    ],
    async assert({ page, session }) {
      await chooseFaces(page)
      const desktop = await readAnswer(page)
      const initial = await readOverflow(page)
      const previews = await changeStyle(page, copy.chatStyleDesktop, copy.chatStyleClassic)
      const classic = await readAnswer(page)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForSkin(page)
      if (!await dismissOverlays(page)) throw new Error('chatTypography: reload left a dialog open')
      const reloaded = await readAnswer(page)
      const classicPreviews = await changeStyle(page, copy.chatStyleClassic, copy.chatStyleHost)
      const native = await readAnswer(page)
      const nativePreviews = await changeStyle(page, copy.chatStyleHost, copy.chatStyleDesktop)
      const restored = await readAnswer(page)
      const copied = await exerciseCode(page)
      const wide = await readOverflow(page)
      await page.setViewportSize({ width: 390, height: 844 })
      // The wide sidebar still owns its column on the first resize frame.
      await page.waitForFunction(selector => document.querySelector(selector)?.clientWidth > innerWidth / 2, HOST.answerRow)
      const narrow = await readOverflow(page)
      const { table, code, list } = desktop
      return [
        check('缺省正文使用无衬线字体、读者字号及 1.4 倍行高', desktop.size === PROSE_SIZE && desktop.line === PROSE_SIZE * 1.4 &&
          desktop.family.includes('sans-serif') && !desktop.family.includes('Serif') && !desktop.family.includes('Georgia') && desktop.headingFamily === desktop.family, JSON.stringify(desktop)),
        check('中文标题保留正常字距，标题前留白大于段间距，标题后更紧凑', desktop.tracking === 'normal' &&
          desktop.beforeHeading > desktop.paragraphGap && desktop.paragraphGap > desktop.afterHeading && desktop.afterHeading > 0, JSON.stringify(desktop)),
        check('列表悬挂缩进，嵌套逐级右移，条目间距小于段间距，组后保留分节间距', list.outside && list.indented &&
          list.itemGap > 0 && list.itemGap < desktop.paragraphGap && list.after === desktop.beforeHeading, JSON.stringify(list)),
        check('表格同正文字号、无边框与外侧内边距，保留列对齐', table.sameSize && table.frame === 0 && table.left === 0 &&
          table.right === 0 && table.aligned === 'left,center,right', JSON.stringify(table)),
        check('行内代码随正文缩小，独立代码字号和自选字体生效', desktop.inline === PROSE_SIZE * 0.875 && code.size === CODE_SIZE &&
          code.family.includes(CODE_FACE), JSON.stringify({ inline: desktop.inline, code })),
        check('短命令按内容定宽，保留语言、高亮和可复制的原文', code.compact && code.language && copied, JSON.stringify({ code, copied })),
        check('宽表和超长标识符在宽窄窗口均可独立滚动', [initial, wide, narrow].every(value => value.table && value.code && value.contained), JSON.stringify({ initial, wide, narrow })),
        check('Classic 即时恢复衬线正文、表格外框与整行代码', classic.family.includes('Serif') && classic.line > desktop.line &&
          classic.table.frame > 0 && classic.table.left > 0 && !classic.code.compact, JSON.stringify(classic)),
        check('重新加载保持 Classic 选择与排版', isDeepStrictEqual(reloaded, classic), JSON.stringify(reloaded)),
        check('DSH 原生撤回表格外框与自定义段间距', native.table.frame === 0 && !native.code.compact &&
          native.paragraphGap !== desktop.paragraphGap && native.paragraphGap !== classic.paragraphGap, JSON.stringify(native)),
        check('切换样式保留正文大小、代码字体与设置页字体预览', [classic, native].every(value => value.size === PROSE_SIZE && value.code.family.includes(CODE_FACE)) &&
          previews.length === 3 && [classicPreviews, nativePreviews].every(value => isDeepStrictEqual(previews, value)), JSON.stringify({ previews, classicPreviews, nativePreviews })),
        check('表头和正文行分隔线同宽同色，末行无下边框', table.dividers[0].style === 'solid' &&
          isDeepStrictEqual(table.dividers[0], table.dividers[1]) && table.dividers.at(-1).style === 'none', JSON.stringify(table.dividers)),
        check('Desktop 保留原生网页和各类文件链接图标，Classic 保持纯文字',
          isDeepStrictEqual(native.linkIcons, Object.keys(LINKS)) && isDeepStrictEqual(desktop.linkIcons, native.linkIcons) && classic.linkIcons.length === 0,
          JSON.stringify([desktop.linkIcons, native.linkIcons, classic.linkIcons])),
        check('切回 Desktop 即时恢复缺省排版', isDeepStrictEqual(restored, desktop), JSON.stringify(restored)),
        check('控制台没有异常', session.problems.length === 0, session.problems.slice(0, 3).join(' | ')),
      ]
    },
  }
}
