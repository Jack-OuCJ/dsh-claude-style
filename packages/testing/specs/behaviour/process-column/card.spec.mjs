/**
 * Under the column layout an open process group's rows stand in one bordered
 * card: a line a row, a separator between them, an icon leading each row and a
 * chevron trailing every row that opens. The card keeps the host's own window on
 * the group, and the flat layout is the host's list untouched.
 *
 * @capability process-column
 * @features process-column,chat-fold
 * @risk The column layout leaves a group as the host's flat list, hides the only words a row has, stacks rows over each other, grows the transcript with a long group instead of scrolling it inside the card, or leaves its card behind once the reader goes back to the flat layout.
 */
import parser from 'postcss-selector-parser'
import { CONVERSATION_PARTS, PAGE_PARTS } from '@dsh-claude-style/engine/parts-table'
import { spec, host } from '../../fixtures/behaviour.mjs'
import { partClass } from '../../fixtures/parts.mjs'

/**
 * One process group in the conversation's scroller: a thought with its
 * description, a named call, and a thought whose title stands alone; each row is
 * the host's DisclosureRow, the description only where there is one.
 */
async function mountGroup(t) {
  await t.page.evaluate((m) => {
    const element = (pairs, className, tag = 'div') => {
      const node = document.createElement(tag)
      for (const [name, value] of pairs) node.setAttribute(name, value)
      if (className !== undefined) node.className = className
      return node
    }
    const row = (kind, part, variant, title, description) => {
      const item = element([[m.kind, kind], ...(part === null ? [] : [[m.part, part]])])
      const root = element(variant)
      const header = element(m.header)
      const disclosure = element([...m.disclosure, ...m.expandable, ['aria-expanded', 'false']], m.rowClass)
      const leading = element([], m.leadingClass, 'span')
      leading.textContent = '•'
      const words = document.createElement('span')
      const titleWords = element([], m.titleClass, 'span')
      titleWords.textContent = title
      words.append(titleWords)
      if (description !== null) {
        words.append(element(m.decoration, undefined, 'span'))
        const text = document.createElement('span')
        text.textContent = description
        words.append(text)
      }
      disclosure.append(leading, words)
      header.append(disclosure)
      root.append(header)
      item.append(root)
      return item
    }
    const group = element(m.group)
    group.id = 'process-group'
    const body = element(m.body)
    const content = element(m.content)
    content.append(
      row(m.stepKind, m.reasoning, [...m.think, [m.preview, 'true']], '思考', '先看清工作区里有哪些文件'),
      row(m.toolKind, null, [], '查找文件', '*.md'),
      row(m.stepKind, m.reasoning, m.think, '思考', null),
    )
    const shell = document.createElement('div')
    const activity = element(m.activity, undefined, 'button')
    const label = document.createElement('span')
    label.textContent = 'Read'
    activity.append(label)
    shell.append(activity)
    body.append(content)
    group.append(shell, body)
    document.querySelector(m.scroller).append(group)
  }, {
    scroller: host('chat.scroller'),
    group: host.attributes('process.group'),
    activity: parser().astSync(host('process.activity')).first.nodes.filter(node => node.type === 'attribute').map(node => [node.attribute, 'read']),
    body: host.attributes('process.body'),
    content: host.attributes('process.content'),
    kind: host('chat.user-row'),
    part: host('chat.group-part'),
    stepKind: host('chat.assistant-step-kind'),
    toolKind: host('chat.tool-call-kind'),
    reasoning: host('chat.group-part-reasoning'),
    think: host.attributes('chat.think-row'),
    preview: host('chat.think-preview'),
    header: host.attributes('fold.disclosure-header'),
    disclosure: host.attributes('fold.disclosure'),
    expandable: host.attributes('fold.expandable'),
    decoration: host.attributes('fold.shimmer-decoration'),
    rowClass: partClass(CONVERSATION_PARTS, 'row'),
    leadingClass: partClass(CONVERSATION_PARTS, 'row-leading'),
    titleClass: partClass(PAGE_PARTS, 'text-title'),
  })
  await t.settle()
}

/** What the reader sees of the group: its edge, each row's height and words, and what leads and trails each row. */
async function readGroup(t) {
  return t.page.evaluate(([bodySelector, contentSelector, disclosureSelector]) => {
    const body = document.querySelector(bodySelector)
    const rows = [...document.querySelector(contentSelector).children]
    return {
      border: getComputedStyle(body).borderTopWidth,
      rows: rows.map((item) => {
        const disclosure = item.querySelector(disclosureSelector)
        const leading = disclosure.firstElementChild
        return {
          height: Math.round(item.getBoundingClientRect().height),
          lineHeight: Math.round(disclosure.getBoundingClientRect().height),
          bottomPadding: getComputedStyle(item).paddingBottom,
          separator: getComputedStyle(item).borderTopWidth !== '0px',
          // The separator is a box of its own, so the words are read without the breaks around it.
          words: disclosure.lastElementChild.innerText.replace(/\s+/g, ''),
          leads: leading.checkVisibility(),
          trails: getComputedStyle(disclosure, '::after').content !== 'none',
        }
      }),
    }
  }, [host('process.body'), host('process.content'), host('fold.disclosure')])
}

export default spec({ page: 'composer' }, ({ test }) => {
  test('the column layout draws the group as one card of single-line rows, and the flat layout gives the host its list back', async (t) => {
    await mountGroup(t)
    const flat = await readGroup(t)
    t.expectThat.equal(flat.border, '0px', 'the flat layout draws no card')
    t.expectThat.equal(flat.rows.map((row) => [row.leads, row.trails, row.separator]), [[true, false, false], [true, false, false], [true, false, false]], 'the flat layout keeps every icon and adds no chevron or separator')

    await t.prefs({ processRows: 'column' })
    const column = await readGroup(t)
    t.expectThat.equal(column.border, '1px', 'the column layout draws the body as a card')
    t.expectThat.equal(column.rows.map((row) => row.words), ['先看清工作区里有哪些文件', '查找文件*.md', '思考'], 'a thought reads as itself, a call keeps its verb, and a lone title stays')
    t.expectThat.equal(column.rows.map((row) => [row.leads, row.trails]), [[true, true], [true, true], [true, true]], 'each row keeps its icon and has one trailing disclosure')
    t.expectThat.equal(column.rows.map((row) => row.separator), [false, true, true], 'a separator stands between rows and none above the first')
    t.expectThat.equal(column.rows.map((row) => row.bottomPadding), ['0px', '0px', '6px'], 'a trailing thought leaves room above the card’s bottom edge')
    const [first, ...rest] = column.rows.map((row) => row.lineHeight)
    t.expectThat.equal(rest.map((height) => Math.abs(height - first) <= 1), [true, true], 'every row stands at one height, a thought and a call alike')

    const expandedMode = host('process.expanded-mode')
    for (const mode of ['compact', 'standard', 'detailed', 'fully-expanded']) {
      await t.page.evaluate(([attribute, value]) => {
        document.querySelector('#process-group').setAttribute(attribute, value)
      }, [expandedMode, mode])
      t.expectThat.equal((await readGroup(t)).border, '1px', `the ${mode} tier keeps the card around its body`)
    }

    await t.prefs({ processRows: 'flat' })
    t.expectThat.equal(await readGroup(t), flat, 'going back to the flat layout leaves the group as the host drew it')
  })

  test('the column header counts hidden calls even with chat animations off', async (t) => {
    await t.prefs({ chatAnimations: false, motion: 'full', processRows: 'column' })
    await mountGroup(t)
    await t.page.evaluate(content => {
      const list = document.querySelector(content)
      const call = list.children[1]
      const hiddenCall = call.cloneNode(true)
      hiddenCall.hidden = true
      list.replaceChildren(call, hiddenCall, hiddenCall.cloneNode(true))
    }, host('process.content'))
    const expectTitle = async (count, reason) => {
      const title = await t.page.waitForFunction(([activity, expected]) => {
        const header = document.querySelector(activity)
        if (!header.innerText.includes(expected)) return null
        return [header.getAttribute('aria-label')?.match(/\d+/g) ?? [], header.firstElementChild.checkVisibility(), header.getAnimations({ subtree: true }).length]
      }, [host('process.activity'), count ?? 'Read'])
      t.expectThat.equal(await title.jsonValue(), [count ? [count] : [], count === null, 0], reason)
    }
    await expectTitle('3', 'three calls share one visible row and replace the category label')
    await t.page.evaluate(content => {
      const list = document.querySelector(content)
      list.append(list.firstElementChild.cloneNode(true))
    }, host('process.content'))
    await expectTitle('4', 'a new call increments the total without rolling')
    await t.prefs({ chatAnimations: true })
    await expectTitle('4', 'animated summaries count the same calls')
    await t.prefs({ chatAnimations: false })
    await expectTitle('4', 'switching animations off keeps the count')
    await t.prefs({ processRows: 'flat' })
    await expectTitle(null, 'flat mode returns the original label')
  })

  test('a single call needs no group toggle, and growing or leaving the column restores it', async (t) => {
    await mountGroup(t)
    await t.page.evaluate(content => {
      const list = document.querySelector(content)
      list.replaceChildren(list.children[1])
      list.parentElement.setAttribute('hidden', 'until-found')
    }, host('process.content'))
    const visibility = async () => {
      await t.settle()
      return t.page.evaluate(([activity, content]) => [document.querySelector(activity).checkVisibility(),
        document.querySelector(content).firstElementChild.getBoundingClientRect().height > 0], [host('process.activity'), host('process.content')])
    }
    await t.prefs({ processRows: 'column' })
    t.expectThat.equal(await visibility(), [false, true], 'only the call is shown')
    const revealed = await t.page.evaluate(content => {
      const list = document.querySelector(content)
      let requested = false
      list.parentElement.addEventListener('beforematch', () => { requested = true }, { once: true })
      list.firstElementChild.click()
      return requested
    }, host('process.content'))
    t.expectThat.equal(revealed, true, 'interacting with the single call requests a reveal from its searchable host fold')
    await t.page.evaluate(([content, kind, context]) => {
      const injection = document.createElement('div')
      injection.setAttribute(kind, context)
      document.querySelector(content).prepend(injection)
    }, [host('process.content'), host('chat.user-row'), host('chat.context-kind')])
    t.expectThat.equal((await visibility())[0], false, 'session context does not add a call')
    await t.page.evaluate(content => document.querySelector(content).append(document.createElement('div')), host('process.content'))
    t.expectThat.equal((await visibility())[0], true, 'a second member brings back the group toggle')
    await t.page.evaluate(content => document.querySelector(content).lastElementChild.remove(), host('process.content'))
    await t.prefs({ processRows: 'flat' })
    t.expectThat.equal((await visibility())[0], true, 'the original control returns')
  })

  test('the column layout keeps the host’s window on the group body, and an opened thought scrolls with it', async (t) => {
    await mountGroup(t)
    await t.prefs({ processRows: 'column' })
    const expandedMode = host('process.expanded-mode')
    const reading = await t.page.evaluate(([bodySelector, contentSelector, thinkSelector, headerSelector, groupSelector, expanded, mode]) => {
      const body = document.querySelector(bodySelector)
      const group = document.querySelector(groupSelector)
      const thought = [...document.querySelector(contentSelector).querySelectorAll(thinkSelector)].at(-1)
      thought.setAttribute(expanded, '')
      const detail = document.createElement('div')
      detail.style.height = '800px'
      thought.querySelector(headerSelector).after(detail)
      const capped = getComputedStyle(body)
      const cappedReading = {
        max: Math.round(Number.parseFloat(capped.maxHeight)),
        overflow: capped.overflowY,
        gutter: capped.scrollbarGutter,
        client: Math.round(body.clientHeight),
        scroll: Math.round(body.scrollHeight),
        detailOverflow: getComputedStyle(detail).overflowY,
      }
      group.setAttribute(mode, 'detailed')
      const lifted = getComputedStyle(body)
      return {
        cap: Math.round(Math.min(400, window.innerHeight / 2)),
        capped: cappedReading,
        lifted: { max: lifted.maxHeight, overflow: lifted.overflowY, client: Math.round(body.clientHeight) },
      }
    }, [host('process.body'), host('process.content'), host('chat.think-row'), host('fold.disclosure-header'), host('process.group'), host('fold.expanded'), expandedMode])
    t.expectThat.equal(reading.capped.max, reading.cap, 'the card stands at the host’s cap on a process body')
    t.expectThat.equal(reading.capped.overflow, 'auto', 'the group scrolls inside the card the way the host scrolls it')
    t.expectThat.equal(reading.capped.gutter, 'auto', 'a short group keeps no empty gutter beside the card’s border')
    t.expectThat.equal(reading.capped.client, reading.cap - 2, 'a long group fills the cap and no further, inside the card’s border')
    t.expectThat.equal(reading.capped.scroll > reading.capped.client, true, 'the group’s own text is what scrolls, not the transcript it stands in')
    t.expectThat.equal(reading.capped.detailOverflow, 'visible', 'an opened thought adds no second scrollbar inside the card')
    t.expectThat.equal(reading.lifted.max, 'none', 'the tier that lifts the host’s cap lifts the card with it')
    t.expectThat.equal(reading.lifted.overflow, 'visible', 'an uncapped group draws no scroll area in the card')
    t.expectThat.equal(reading.lifted.client > reading.cap, true, 'an uncapped group grows with its opened thought')
  })
})
