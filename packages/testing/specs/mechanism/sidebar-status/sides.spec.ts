/**
 * @capability sidebar-status
 * @features sidebar-status
 * @risk A chosen side moves the title, or leaves the host's leading band unpainted so a third-party mark covers the title's first glyph.
 */
import { expect, test } from 'vitest'
import { DARK_THEME_ATTRIBUTE, SIDEBAR_SECTION_SELECTOR, TASK_DAY_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { attach } from '../../fixtures/host-markup'
import { bodyAttribute, mount, nativeDot, PART, removeAfterTest } from './fixture'
import { surfaceAttribute, surfaceProperty, surfaceSelector } from '../../fixtures/surface'

const SIDE = surfaceAttribute('sidebar-status.side')
const STATUS = surfaceAttribute('sidebar-status.row')

/** Where the title starts, measured from the row's own leading edge. */
function titleOffset(row: Element, title: Element): number {
  return Math.round(title.getBoundingClientRect().left - row.getBoundingClientRect().left)
}

test.each(['pinned', 'projects', 'tasks'])('%s anchors one unread mark inside the changing glyph', name => {
  const section = attach(document.body, SIDEBAR_SECTION_SELECTOR, name)
  removeAfterTest(section)
  const parent = name === 'tasks' ? attach(section, TASK_DAY_SELECTOR, 'today') : section
  const view = mount(null)
  parent.append(view.row)
  view.sync()
  const icon = view.row.querySelector(surfaceSelector('sidebar-status.session-icon'))!
  const readMask = getComputedStyle(icon).maskImage
  const initial = titleOffset(view.row, view.title)
  for (const dark of [false, true]) {
    bodyAttribute(DARK_THEME_ATTRIBUTE, dark ? '' : null)
    const dot = nativeDot('done')
    view.seat.prepend(dot)
    view.sync()
    expect(getComputedStyle(icon).maskImage).not.toBe(readMask)
    expect(getComputedStyle(icon).maskImage).not.toBe('none')
    const ink = document.createElement('span').style
    ink.color = getComputedStyle(section).getPropertyValue(surfaceProperty('sidebar-status.unread-ink'))
    expect(getComputedStyle(dot).color).toBe(ink.color)
    expect(getComputedStyle(dot).boxShadow).toBe('none')
    const mark = getComputedStyle(dot, '::after').clipPath
    const circle = mark.match(/^circle\(([\d.]+)px at ([\d.]+)px ([\d.]+)px\)$/)
    expect(circle).not.toBeNull()
    const [radius, x, y] = circle!.slice(1).map(Number)
    const { clientWidth, clientHeight } = icon
    expect(2 * radius / clientWidth).toBe(7 / 16)
    expect(Math.min(x, y, clientWidth - x, clientHeight - y)).toBeGreaterThanOrEqual(radius)
    if (name === 'tasks') {
      section.append(view.row)
      expect(getComputedStyle(dot, '::after').clipPath).not.toBe(mark)
      parent.append(view.row)
    }
    expect(dot.getBoundingClientRect().toJSON()).toEqual(icon.getBoundingClientRect().toJSON())
    expect(titleOffset(view.row, view.title)).toBe(initial)
    dot.remove()
    view.sync()
    expect(getComputedStyle(icon).maskImage).toBe(readMask)
    expect(titleOffset(view.row, view.title)).toBe(initial)
  }
})

test('grouped sessions keep the title fixed when the running indicator changes sides', () => {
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
  expect(unread.right).toBeLessThanOrEqual(view.title.getBoundingClientRect().left)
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
  const leading = running.getBoundingClientRect()
  expect(leading.left).toBeGreaterThan(unread.left)
  expect(leading.top).toBeGreaterThan(row.top + row.height / 2)
  expect(leading.right).toBeLessThan(view.title.getBoundingClientRect().left)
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
