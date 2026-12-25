/**
 * @capability sidebar-status
 * @features sidebar-status
 * @risk A task badge can obscure the real name or shorten an ordinary conversation with the same prefix.
 */
import { expect, test } from 'vitest'
import { WorkspaceGroupStatus } from '@dsh-claude-style/client/mechanisms'
import { SESSION_ROW_KEY_ATTRIBUTE, SESSION_SCHEDULE_SELECTOR, SIDEBAR_COLLAPSED_ATTRIBUTE, SIDEBAR_SECTION_SELECTOR, TASK_DAY_SELECTOR, WORKSPACE_ROW_EXPANDED_ATTRIBUTE, WORKSPACE_ROW_RUNNING_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { attach } from '../../fixtures/host-markup'
import { surfaceSelector } from '../../fixtures/surface'
import { mount, PART, removeAfterTest } from './fixture'

function section(name: string) {
  const root = attach(document.body, SIDEBAR_SECTION_SELECTOR, name)
  removeAfterTest(root)
  return root
}

test('Recent and Pinned share an inset; the rail keeps the native header spacing', () => {
  const recent = section('recent')
  const header = attach(recent, `[${PART}~="section-header"]`)
  const group = attach(recent, `[${PART}~="group-section"]`)
  const session = mount(null)
  group.append(session.row)
  const pinned = mount(null)
  section('pinned').append(pinned.row)
  session.sync()
  pinned.sync()
  expect(session.title.getBoundingClientRect().left).toBe(pinned.title.getBoundingClientRect().left)
  const frame = document.createElement('div')
  document.body.append(frame)
  removeAfterTest(frame)
  frame.setAttribute(SIDEBAR_COLLAPSED_ATTRIBUTE, '')
  frame.append(recent)
  const native = attach(frame, `[${PART}~="section-header"]`)
  const spacing = document.createElement('style')
  spacing.textContent = `[${SIDEBAR_COLLAPSED_ATTRIBUTE}] [${PART}~="section-header"] { padding-inline-start: 1em }`
  frame.append(spacing)
  expect(getComputedStyle(header).paddingInlineStart).toBe(getComputedStyle(native).paddingInlineStart)
})

test('the native clock follows the title without replacing its bubble or displacing trailing controls', () => {
  const view = mount(null)
  section('pinned').append(view.row)
  view.sync()
  const start = view.title.getBoundingClientRect().left
  const clock = attach(view.outlet, SESSION_SCHEDULE_SELECTOR)
  clock.textContent = '◷'
  const muted = document.createElement('span')
  muted.textContent = '🔕'
  const pin = document.createElement('span')
  pin.textContent = '📌'
  view.actions.prepend(muted, pin)
  view.sync()
  expect(view.row.querySelector(surfaceSelector('sidebar-status.session-icon'))).not.toBeNull()
  expect(view.title.getBoundingClientRect().left).toBe(start)
  expect(clock.getBoundingClientRect().left).toBeGreaterThanOrEqual(view.title.getBoundingClientRect().right)
  expect(clock.getBoundingClientRect().right).toBeLessThanOrEqual(muted.getBoundingClientRect().left)
  expect(muted.getBoundingClientRect().right).toBeLessThanOrEqual(pin.getBoundingClientRect().left)
  expect(clock.parentNode).toBe(view.outlet)
})

function workspace(parent: HTMLElement) {
  const row = attach(parent, `[${PART}~="project-row"]`)
  row.setAttribute(SESSION_ROW_KEY_ATTRIBUTE, 'workspace:one')
  row.setAttribute(WORKSPACE_ROW_RUNNING_ATTRIBUTE, 'false')
  row.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'false')
  const folder = attach(row, `[${PART}~="row-folder"]`)
  const label = attach(row, `[${PART}~="row-project-text"]`)
  const title = attach(label, `[${PART}~="row-title"]`)
  title.textContent = '[Agent] 🌱 test [Agent] 42'
  return { row, title, folder }
}

test('folders change shape in place, task robots do not, and only child conversations indent', () => {
  const projects = section('projects')
  const group = attach(projects, `[${PART}~="group-section"]`)
  const { row, title, folder } = workspace(group)
  const day = attach(section('tasks'), TASK_DAY_SELECTOR, 'earlier')
  const task = workspace(attach(day, `[${PART}~="group-section"]`))
  const pinned = mount(null)
  section('pinned').append(pinned.row)
  const child = mount(null)
  group.append(child.row)
  pinned.sync()
  child.sync()
  const mask = (element: Element) => getComputedStyle(element).maskImage
  const icon = (element: Element) => element.querySelector(surfaceSelector('sidebar-status.session-icon'))!
  const closed = mask(folder)
  const start = title.getBoundingClientRect().left
  expect(closed).not.toBe('none')
  expect(pinned.title.getBoundingClientRect().left).toBe(start)
  expect(task.title.getBoundingClientRect().left).toBe(start)
  expect(task.folder.offsetWidth).toBe(folder.offsetWidth)
  expect(task.folder.getBoundingClientRect().width / folder.getBoundingClientRect().width).toBeCloseTo(1.11)
  expect(child.title.getBoundingClientRect().left).toBeGreaterThan(start)
  expect(mask(icon(child.row))).toBe(mask(icon(pinned.row)))
  row.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'true')
  expect(mask(folder)).not.toBe(closed)
  expect(title.getBoundingClientRect().left).toBe(start)
  const bot = mask(task.folder)
  task.row.setAttribute(WORKSPACE_ROW_EXPANDED_ATTRIBUTE, 'true')
  task.row.after(child.row)
  expect(mask(task.folder)).toBe(bot)
  expect(new Set([closed, mask(folder), bot, mask(icon(pinned.row)), mask(icon(child.row))]).size).toBe(5)
})

test('only a native task workspace clips its leading marker and keeps the original text for the host', () => {
  const day = attach(section('tasks'), TASK_DAY_SELECTOR, 'earlier')
  const { row, title } = workspace(day)
  const groups = new WorkspaceGroupStatus(undefined as never, () => [row], () => {})
  const sync = () => { groups.measure(); groups.sync() }
  const indent = () => parseFloat(getComputedStyle(title).textIndent)
  const initial = indent()
  try {
    sync()
    expect(indent()).toBeLessThan(initial)
    expect(title.textContent).toBe('[Agent] 🌱 test [Agent] 42')
    const range = document.createRange()
    range.setStart(title.firstChild!, '[Agent] '.length)
    range.setEnd(title.firstChild!, title.textContent!.length)
    expect(range.getBoundingClientRect().left).toBeCloseTo(title.getBoundingClientRect().left, 0)
    title.textContent = 'Manual [Agent]'
    sync()
    expect(indent()).toBe(initial)
    title.textContent = '[Agent] same title'
    sync()
    expect(indent()).toBeLessThan(initial)
    section('projects').append(row)
    sync()
    expect(indent()).toBe(initial)
    day.append(row)
    sync()
  } finally {
    groups.dispose()
  }
  expect(indent()).toBe(initial)
})

test('a pinned conversation keeps its emoji and full prefix through repeated passes and teardown', () => {
  const view = mount('done')
  section('pinned').append(view.row)
  const text = '[Agent] 🌱🌱 notes'
  view.title.textContent = text
  view.sync()
  view.sync()
  const icon = surfaceSelector('sidebar-status.session-icon')
  expect(view.row.querySelectorAll(icon)).toHaveLength(1)
  expect(view.row.querySelector(icon)?.getAttribute('aria-hidden')).toBe('true')
  expect(view.title.textContent).toBe(text)
  view.right.dispose()
  expect(view.row.querySelector(icon)).toBeNull()
})
