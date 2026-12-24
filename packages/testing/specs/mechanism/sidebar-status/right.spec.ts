/**
 * @capability sidebar-status
 * @features sidebar-status
 * @risk Repositioning native status loses controls or accessible labels, covers the session menu, or moves third-party leading content away from its own layout.
 */
import { expect, test } from 'vitest'
import { userEvent } from 'vitest/browser'
import { SESSION_PHASE_ATTRIBUTE, SLOT_ITEM_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { hostElement } from '../../fixtures/host-markup'
import { bodyAttribute, keyboardFocus, mount, nativeDot, PART } from './fixture'
import { surfaceAttribute } from '../../fixtures/surface'

const STATUS = surfaceAttribute('sidebar-status.row')
const ONGOING_INDICATOR = surfaceAttribute('skin.ongoing-indicator')

function center(element: Element) {
  const rect = element.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

function avoidsMenu(indicator: Element, menu: Element, direction: 'ltr' | 'rtl'): void {
  const light = indicator.getBoundingClientRect()
  const control = menu.getBoundingClientRect()
  if (direction === 'ltr') expect(control.right).toBeLessThanOrEqual(light.left)
  else expect(control.left).toBeGreaterThanOrEqual(light.right)
}

test.each(['ongoing', 'warning', 'done', 'error'])('%s native status moves visually to the end with identity, listener and aria intact', state => {
  const view = mount(state)
  const dot = view.dot as Element
  const labels = dot.textContent
  const originalNodes = [...view.seat.childNodes]
  const originalStyle = dot.getAttribute('style')
  let clicks = 0
  dot.addEventListener('click', () => { clicks += 1 })
  view.sync()
  expect(view.row.getAttribute(STATUS)).toBe('active')
  originalNodes.forEach((node, index) => expect(view.seat.childNodes[index]).toBe(node))
  expect(dot.parentElement).toBe(view.seat)
  expect(dot.getAttribute('aria-label')).toBe(`Native ${state}`)
  expect(dot.textContent).toBe(labels)
  expect(dot.getAttribute('style')).toBe(originalStyle)
  dot.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  expect(clicks).toBe(1)
  expect(getComputedStyle(view.seat).position).toBe('absolute')
  expect(center(dot).x).toBeGreaterThan(center(view.row).x)
  avoidsMenu(dot, view.menu, 'ltr')
})

test.each(['left', 'right'])('session ring on the %s preference shares the menu column and clears while open', async side => {
  bodyAttribute(surfaceAttribute('sidebar-status.side'), side)
  bodyAttribute(ONGOING_INDICATOR, 'ring')
  const view = mount('idle')
  view.menu.setAttribute(PART, 'row-icon-button')
  view.menu.style.removeProperty('width')
  view.sync()
  const start = () => view.title.getBoundingClientRect().left
  const resting = start()
  const ring = nativeDot('ongoing')
  view.dot!.replaceWith(ring)
  view.sync()
  expect(center(ring).x).toBeGreaterThan(center(view.row).x)
  expect(getComputedStyle(ring).pointerEvents).toBe('none')
  expect(start()).toBe(resting)
  const x = center(ring).x
  try {
    await userEvent.hover(view.row)
    expect(getComputedStyle(ring).visibility).toBe('hidden')
    expect(center(view.menu).x).toBeCloseTo(x)
    expect(start()).toBe(resting)
    view.row.setAttribute(PART, 'session-row row-menu-open')
    await userEvent.unhover(view.row)
    expect(getComputedStyle(ring).visibility).toBe('hidden')
    ring.replaceWith(nativeDot('idle'))
    view.sync()
    view.row.setAttribute(PART, 'session-row')
    expect(getComputedStyle(view.seat).visibility).toBe('hidden')
    expect(start()).toBe(resting)
  } finally {
    await userEvent.unhover(document.body)
  }
})

test.each(['warning', 'error', 'ongoing'])('the trailing %s seat yields pointer hits to the revealed button', async state => {
  bodyAttribute(surfaceAttribute('sidebar-status.side'), 'right')
  bodyAttribute(ONGOING_INDICATOR, 'breathe')
  const view = mount(state)
  view.sync()
  let clicks = 0
  view.menu.addEventListener('click', () => { clicks++ })
  try {
    await userEvent.hover(view.row)
    const { x, y } = center(view.menu)
    expect(document.elementFromPoint(x, y)).toBe(view.menu)
    await userEvent.click(view.menu)
    expect(clicks).toBe(1)
  } finally {
    await userEvent.unhover(document.body)
  }
})

test('keyboard focus replaces even a static session ring and preserves the external leading action', () => {
  bodyAttribute(ONGOING_INDICATOR, 'ring')
  bodyAttribute(surfaceAttribute('skin.motion'), 'reduced')
  const view = mount('ongoing')
  view.sync()
  expect(getComputedStyle(view.dot!).animationName).toBe('none')
  expect(getComputedStyle(view.dot!).visibility).toBe('visible')
  const label = document.createElement('span')
  label.textContent = 'Running'
  view.seat.append(label)
  keyboardFocus(view.row)
  expect(getComputedStyle(view.dot!).visibility).toBe('hidden')
  expect(getComputedStyle(label).visibility).toBe('visible')
  view.row.blur()
  expect(getComputedStyle(view.dot!).visibility).toBe('visible')
  view.dot!.remove()
  const extension = document.createElement('button')
  view.outlet.append(extension)
  view.sync()
  extension.focus()
  expect(getComputedStyle(extension).visibility).toBe('visible')
})

test('idle state, an empty seat and an empty native outlet paint no hollow indicator', () => {
  for (const state of [null, 'idle']) for (const emptyOutlet of [true, false]) {
    const view = mount(state)
    if (emptyOutlet === false) view.outlet.remove()
    view.sync()
    expect(view.row.getAttribute(STATUS)).toBe('idle')
    expect(getComputedStyle(view.seat).visibility).toBe('hidden')
    expect(getComputedStyle(view.seat, '::after').content).toBe('none')
    if (emptyOutlet) expect(getComputedStyle(view.outlet, '::after').content).toBe('none')
  }
})

test('foreign leading content keeps its layout and nested state labels do not claim native ownership', () => {
  const view = mount(null)
  const foreign = document.createElement('button')
  foreign.textContent = 'Third-party leading action'
  foreign.append(nativeDot('warning'))
  view.outlet.append(foreign)
  const before = foreign.getBoundingClientRect().left
  let clicks = 0
  foreign.addEventListener('click', () => { clicks += 1 })
  view.sync()
  expect(view.row.getAttribute(STATUS)).toBe('foreign')
  expect(getComputedStyle(view.seat).position).toBe('static')
  expect(foreign.getBoundingClientRect().left).toBe(before)
  expect(foreign.parentElement).toBe(view.outlet)
  foreign.click()
  expect(clicks).toBe(1)
})

test('repeated sync observes active, idle and foreign state without additional DOM mutations', () => {
  for (const state of ['ongoing', 'idle', null]) {
    const view = mount(state)
    if (state === null) view.outlet.append(document.createElement('button'))
    view.sync()
    const watch = new MutationObserver(() => {})
    watch.observe(view.row, { attributes: true, childList: true, subtree: true })
    view.sync()
    view.sync()
    expect(watch.takeRecords()).toEqual([])
    watch.disconnect()
  }
})

test('dispose removes only its own ownership marker and preserves native content and listeners', () => {
  const view = mount('warning')
  const attributes = [...view.row.attributes].map(attribute => [attribute.name, attribute.value])
  const nodes = [...view.row.childNodes]
  const dot = view.dot as Element
  let clicks = 0
  dot.addEventListener('click', () => { clicks += 1 })
  view.sync()
  view.right.dispose()
  view.right.dispose()
  expect(view.row.getAttribute(STATUS)).toBeNull()
  expect([...view.row.attributes].map(attribute => [attribute.name, attribute.value])).toEqual(attributes)
  nodes.forEach((node, index) => expect(view.row.childNodes[index]).toBe(node))
  expect(dot.parentElement).toBe(view.seat)
  expect(dot.getAttribute(SESSION_PHASE_ATTRIBUTE)).toBe('warning')
  expect(dot.textContent).toBe('Native warning explanation')
  dot.dispatchEvent(new MouseEvent('click'))
  expect(clicks).toBe(1)
  expect(getComputedStyle(view.seat).position).toBe('static')
})

test.each(['ltr', 'rtl'] as const)('%s native status occupies trailing padding outside the native menu', direction => {
  const view = mount('ongoing', direction)
  view.sync()
  const dot = view.dot as Element
  const dotBox = dot.getBoundingClientRect()
  const rowBox = view.row.getBoundingClientRect()
  if (direction === 'ltr') {
    expect(center(dot).x).toBeGreaterThan(center(view.row).x)
    expect(rowBox.right - dotBox.left).toBeLessThanOrEqual(Number.parseFloat(getComputedStyle(view.row).paddingInlineEnd))
  } else {
    expect(center(dot).x).toBeLessThan(center(view.row).x)
    expect(dotBox.right - rowBox.left).toBeLessThanOrEqual(Number.parseFloat(getComputedStyle(view.row).paddingInlineEnd))
  }
  expect(dotBox.width).toBeGreaterThan(0)
  expect(dotBox.left).toBeGreaterThanOrEqual(rowBox.left)
  expect(dotBox.right).toBeLessThanOrEqual(rowBox.right)
  expect(center(dot).y).toBeCloseTo(center(view.row).y)
  avoidsMenu(dot, view.menu, direction)
})

test('host replacement, removal and attribute changes are read from the current native seat', () => {
  const view = mount(null)
  view.sync()
  expect(view.row.getAttribute(STATUS)).toBe('idle')
  const next = nativeDot('error')
  view.seat.prepend(next)
  view.sync()
  expect(view.row.getAttribute(STATUS)).toBe('active')
  next.setAttribute(SESSION_PHASE_ATTRIBUTE, 'idle')
  view.sync()
  expect(view.row.getAttribute(STATUS)).toBe('idle')
  expect(getComputedStyle(view.seat).visibility).toBe('hidden')
  next.remove()
  view.sync()
  expect(view.row.getAttribute(STATUS)).toBe('idle')
  const replacement = nativeDot('done')
  view.seat.prepend(replacement)
  view.sync()
  expect(view.row.getAttribute(STATUS)).toBe('active')
  expect(getComputedStyle(view.seat).visibility).toBe('visible')
  expect(replacement.parentElement).toBe(view.seat)
})

test.each(['ltr', 'rtl'] as const)('%s hover and open menus hide the status seat and release its trailing padding', async direction => {
  const view = mount('ongoing', direction)
  view.sync()
  expect(getComputedStyle(view.seat).visibility).toBe('visible')
  expect(getComputedStyle(view.row).paddingInlineEnd).toBe('26px')
  try {
    await userEvent.hover(view.row)
    expect(getComputedStyle(view.dot!).visibility).toBe('hidden')
    expect(getComputedStyle(view.row).paddingInlineEnd).toBe('6px')
    await userEvent.unhover(view.row)
    expect(getComputedStyle(view.seat).visibility).toBe('visible')
    view.row.setAttribute(PART, 'session-row row-menu-open')
    expect(getComputedStyle(view.dot!).visibility).toBe('hidden')
    expect(getComputedStyle(view.row).paddingInlineEnd).toBe('6px')
    view.row.setAttribute(PART, 'session-row')
    expect(getComputedStyle(view.seat).visibility).toBe('visible')
    expect(getComputedStyle(view.row).paddingInlineEnd).toBe('26px')
    expect(view.dot?.parentElement).toBe(view.seat)
  } finally {
    await userEvent.unhover(document.body)
  }
})

test('a populated third-party outlet keeps a mixed native seat leading', () => {
  const view = mount('warning')
  const extension = document.createElement('button')
  extension.textContent = 'Extension action'
  view.outlet.append(extension)
  const leadingCenter = center(view.dot as Element)
  const nativeNodes = [...view.seat.childNodes]
  view.sync()
  expect(view.row.getAttribute(STATUS)).toBe('foreign')
  expect(center(view.dot as Element)).toEqual(leadingCenter)
  nativeNodes.forEach((node, index) => expect(view.seat.childNodes[index]).toBe(node))
  expect(extension.parentElement).toBe(view.outlet)
  expect(getComputedStyle(view.seat).position).toBe('static')
})

test('empty list-slot item wrappers in the leading outlet keep native idle and active ownership', () => {
  const idle = mount(null)
  idle.outlet.append(hostElement(SLOT_ITEM_SELECTOR))
  idle.sync()
  expect(idle.row.getAttribute(STATUS)).toBe('idle')

  const active = mount('ongoing')
  active.outlet.append(hostElement(SLOT_ITEM_SELECTOR))
  active.sync()
  expect(active.row.getAttribute(STATUS)).toBe('active')

  const populated = mount('ongoing')
  const item = hostElement(SLOT_ITEM_SELECTOR)
  const badge = document.createElement('span')
  badge.textContent = 'P'
  item.append(badge)
  populated.outlet.append(item)
  populated.sync()
  expect(populated.row.getAttribute(STATUS)).toBe('foreign')
})

test('span-based ongoing StateDot is bounded over inline size while outer ongoing wrappers stay untouched', () => {
  const view = mount(null)
  const spinner = document.createElement('span')
  spinner.setAttribute(PART, 'state-spinner')
  spinner.setAttribute(SESSION_PHASE_ATTRIBUTE, 'ongoing')
  spinner.style.cssText = 'width:14px;height:14px;--dsh-state-dot-stroke:1.17px;--dsh-state-dot-inset:0.875px'
  const track = document.createElement('span')
  const rotor = document.createElement('span')
  spinner.append(track, rotor)
  view.seat.prepend(spinner)
  view.sync()

  expect(view.row.getAttribute(STATUS)).toBe('active')
  expect(getComputedStyle(spinner).width).toBe('6px')
  expect(getComputedStyle(spinner).height).toBe('6px')
  expect(getComputedStyle(track).display).toBe('none')
  expect(getComputedStyle(rotor).display).toBe('none')

  document.body.setAttribute(ONGOING_INDICATOR, 'ring')
  try {
    expect(getComputedStyle(spinner).width).toBe('10px')
    expect(getComputedStyle(spinner).height).toBe('10px')
  } finally {
    document.body.removeAttribute(ONGOING_INDICATOR)
  }

  const wrapper = document.createElement('span')
  wrapper.setAttribute(SESSION_PHASE_ATTRIBUTE, 'ongoing')
  wrapper.style.cssText = 'display:inline-flex;width:28px;height:28px'
  document.body.append(wrapper)
  try {
    expect(getComputedStyle(wrapper).width).toBe('28px')
    expect(getComputedStyle(wrapper).height).toBe('28px')
  } finally {
    wrapper.remove()
  }
})
