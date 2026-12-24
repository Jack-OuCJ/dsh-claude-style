/**
 * @capability file-rows
 * @features chat-files
 * @risk A changed DiffBlock hides source, or a gap or collapsed tail receives a fictional line number.
 */
import { expect, test } from 'vitest'
import { FRAGMENT_LINE_ATTRIBUTE, markFragmentLines } from '@dsh-claude-style/client/mechanisms'
import { DIFF_ATTRIBUTE, DIFF_BANNER_ATTRIBUTE, DIFF_PARTS } from '@dsh-claude-style/contracts/dom'

function row(kind: keyof typeof DIFF_PARTS, text: string) {
  const element = document.createElement('div')
  element.className = `_diff_${DIFF_PARTS.line} _diff_${DIFF_PARTS[kind]}`
  element.textContent = text
  return element
}

function detail(...rows: HTMLElement[]) {
  const root = document.createElement('div')
  const card = root.appendChild(document.createElement('div'))
  card.setAttribute(DIFF_ATTRIBUTE, '')
  card.appendChild(document.createElement('div')).setAttribute(DIFF_BANNER_ATTRIBUTE, '')
  const body = card.appendChild(document.createElement('div'))
  body.className = `_diff_${DIFF_PARTS.body}`
  body.append(...rows)
  return { root, body, numbers: () => rows.map(line => line.getAttribute(FRAGMENT_LINE_ATTRIBUTE)) }
}

test('only source rows count, even when code looks like a separator or is blank', () => {
  const { root, numbers } = detail(row('path', 'a'), row('del', 'old'), row('add', '⋯'), row('context', ''),
    row('gap', '⋯'), row('add', 'new'), row('path', 'b'), row('del', 'removed'))
  const original = root.outerHTML
  const stop = markFragmentLines(root)
  try {
    expect(numbers()).toEqual([null, '1', '2', '3', null, '1', null, '1'])
  } finally {
    stop()
  }
  expect(root.outerHTML).toBe(original)
})

test('a fold conceals the offset until the next gap; expansion restores the complete sequence', async () => {
  const fold = document.createElement('button')
  fold.ariaExpanded = 'false'
  fold.className = `_diff_${DIFF_PARTS.expand}`
  const { root, body, numbers } = detail(row('path', 'a'), row('context', 'head'), fold,
    row('add', 'tail'), row('gap', '⋯'), row('del', 'last'))
  const stop = markFragmentLines(root)
  try {
    expect(numbers()).toEqual([null, '1', null, '⋯', null, '1'])
    fold.before(row('context', 'middle'))
    fold.ariaExpanded = 'true'
    body.append(fold)
    await Promise.resolve()
    expect(numbers()).toEqual([null, '1', null, '3', null, '1'])
  } finally {
    stop()
  }
})

test('an unknown row withdraws all marks; a source row in the path position stays untouched', async () => {
  const path = row('path', 'a')
  const source = row('add', 'code')
  const { root, body } = detail(path, source)
  const unknown = `_diff_${DIFF_PARTS.line} _diff_unknown`
  const expected = root.outerHTML.replace(source.className, unknown)
  const stop = markFragmentLines(root)
  try {
    source.className = unknown
    await Promise.resolve()
    expect(root.outerHTML).toBe(expected)
    path.remove()
    body.replaceChildren(row('del', 'code'), row('add', 'more'))
    const changed = root.outerHTML
    await Promise.resolve()
    expect(root.outerHTML).toBe(changed)
  } finally {
    stop()
  }
})
