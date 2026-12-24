/**
 * @capability sidebar-status
 * @features sidebar-status
 * @risk A chosen side moves the title, or leaves the host's leading band unpainted so a third-party mark covers the title's first glyph.
 */
import { expect, test } from 'vitest'
import { SIDEBAR_SECTION_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { attach } from '../../fixtures/host-markup'
import { bodyAttribute, mount, nativeDot, PART, removeAfterTest } from './fixture'
import { surfaceAttribute } from '../../fixtures/surface'

const SIDE = surfaceAttribute('sidebar-status.side')
const STATUS = surfaceAttribute('sidebar-status.row')

/** Where the title starts, measured from the row's own leading edge. */
function titleOffset(row: Element, title: Element): number {
  return Math.round(title.getBoundingClientRect().left - row.getBoundingClientRect().left)
}

test('grouped sessions keep the title fixed while unread and leading dots share the icon corner', () => {
  const section = attach(document.body, SIDEBAR_SECTION_SELECTOR, 'pinned')
  removeAfterTest(section)
  const view = mount('done')
  section.append(view.row)
  const start = () => titleOffset(view.row, view.title)
  bodyAttribute(SIDE, 'left')
  view.sync()
  const initial = start()
  const unread = view.dot!.getBoundingClientRect()
  const row = view.row.getBoundingClientRect()
  expect(unread.top).toBeGreaterThan(row.top + row.height / 2)
  expect(unread.right).toBeLessThan(view.title.getBoundingClientRect().left)
  view.row.setAttribute(PART, 'session-row row-menu-open')
  expect(getComputedStyle(view.dot!).visibility).toBe('visible')
  view.row.setAttribute(PART, 'session-row')
  bodyAttribute(SIDE, 'right')
  expect(view.dot!.getBoundingClientRect().left).toBe(unread.left)
  const running = nativeDot('ongoing')
  view.dot!.replaceWith(running)
  view.sync()
  expect(running.getBoundingClientRect().left).toBeGreaterThan(row.left + row.width / 2)
  expect(start()).toBe(initial)
  bodyAttribute(SIDE, 'left')
  expect(running.getBoundingClientRect().left).toBe(unread.left)
  const warning = nativeDot('warning')
  running.replaceWith(warning)
  view.sync()
  expect(warning.getBoundingClientRect().left).toBeGreaterThan(row.left + row.width / 2)
  expect(start()).toBe(initial)
  warning.remove()
  view.sync()
  expect(getComputedStyle(view.seat).visibility).toBe('hidden')
  expect(start()).toBe(initial)
})

test('the trailing side keeps the host leading band reserved', () => {
  bodyAttribute(SIDE, 'right')
  const view = mount('ongoing')
  view.sync()
  expect(getComputedStyle(view.seat).position).toBe('absolute')
  expect(Number.parseFloat(getComputedStyle(view.row).paddingInlineStart)).toBe(20)
  expect(titleOffset(view.row, view.title)).toBe(24)
})

test('the leading side, the default, keeps the host slot in the row flow, drops the trailing column, and leaves the title where it was', () => {
  bodyAttribute(SIDE, 'left')
  const view = mount('ongoing')
  view.sync()
  expect(getComputedStyle(view.seat).position).toBe('static')
  expect(Math.round(view.seat.getBoundingClientRect().left - view.row.getBoundingClientRect().left)).toBe(6)
  expect(Number.parseFloat(getComputedStyle(view.row).paddingInlineEnd)).toBe(6)
  expect(titleOffset(view.row, view.title)).toBe(24)
})

test('a row whose leading seat carries another plugin\'s own content keeps the padding it had on either side', () => {
  for (const side of ['left', 'right']) {
    bodyAttribute(SIDE, side)
    const view = mount('warning')
    view.outlet.append(document.createElement('button'))
    view.sync()
    expect(view.row.getAttribute(STATUS)).toBe('foreign')
    expect(Number.parseFloat(getComputedStyle(view.row).paddingInlineStart)).toBe(6)
  }
})
