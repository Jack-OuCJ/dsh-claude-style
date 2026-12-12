/**
 * Model menu third-party option rows: a zero-layout portal bridge in
 * `conversation.input.overlay` forwards the host's full `SessionStandardProps`
 * and `GlobalStandardProps` kit (such as `useProjection` and host React
 * context) into each `conversation.input.model.options` entry mounted in the
 * picker footer, isolates per-row failures, deduplicates duplicate session
 * mounts, reacts to dynamic slot changes and tears down cleanly when the last
 * picker leaves.
 *
 * @capability model-picker
 * @features model
 * @risk Third-party model menu rows calling `useProjection` or other standard session hooks crash and disappear behind the skin's model picker, duplicate across mounts, or leak slot registrations on teardown.
 */
import { React } from '../../fixtures/react'
import {
  HostThemeContext,
  cleanups,
  createSlotHost,
  createSource,
  runCleanups,
  settle,
} from '../../fixtures/slot-host'
import { afterEach, expect, test, vi } from 'vitest'
import { createPluginOptions, modelPickerCopy } from '@dsh-claude-style/client/mechanisms'
import { MODEL_OPTIONS_SLOT_KEY, MODEL_PANE_SLOT_KEY, MODEL_SPEED_PANE } from '@dsh-claude-style/contracts/services'
import type { HostModelMenuControls, HostModelMenuOptionProps, HostSlotRegistration } from '@dsh-claude-style/contracts/services'
import { MODEL_MENU_PANE_ATTRIBUTE, MODEL_PLUGIN_OPTION_ID_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'

afterEach(() => {
  runCleanups()
  document.body.innerHTML = ''
})

/** A picker's option rows on the harness; the menu's own controls stay idle unless a test hands in its own. */
function createPicker(host: ReturnType<typeof createSlotHost>, controls: {
  locked?: () => boolean
  schedule?: () => void
  displayPane?: (pane: HTMLElement | null, beside?: HTMLButtonElement) => boolean
  dismiss?: () => void
  restoreFocus?: () => void
} = {}) {
  return createPluginOptions({
    ctx: host.ctx,
    slots: () => host.slots,
    locked: controls.locked ?? (() => false),
    dismiss: controls.dismiss ?? (() => {}),
    notice: () => {},
    displayPane: controls.displayPane ?? (() => false),
    restoreFocus: controls.restoreFocus ?? (() => {}),
    schedule: controls.schedule,
  })
}

test('forwards host SessionStandardProps (useProjection), host context, inject hooks and stable callbacks into option rows', async () => {
  const host = createSlotHost('sess-1')
  host.projectionSource('potetoMode').set({ enabled: true })
  const counter = createSource(42)
  const injectCalls = vi.fn()
  const receivedReadModes: Array<unknown> = []
  let locked = false

  function PotetoRow(props: Record<string, unknown>) {
    const useProjection = props.useProjection as (key: string) => { enabled: boolean } | undefined
    const useWorkspaces = props.useWorkspaces as () => string
    const useCounter = props.useCounter as () => number
    const t = props.t as (key: string) => string
    const projected = useProjection('potetoMode')
    const workspace = useWorkspaces()
    const count = useCounter()
    const theme = React.useContext(HostThemeContext)
    receivedReadModes.push(props.readMode)
    return React.createElement(
      'div',
      { className: 'poteto-row' },
      `${t('label')}|${projected?.enabled ? 'on' : 'off'}|${workspace}|${count}|${theme}|${props.locked ? 'locked' : 'open'}`,
    )
  }

  host.addEntry(MODEL_OPTIONS_SLOT_KEY, { options: { id: 'agent-team' }, component: () => React.createElement('div', null, 'host-team') })
  host.addEntry(MODEL_OPTIONS_SLOT_KEY, {
    options: { id: 'pstack-poteto-mode' },
    locale: 'pstack.poteto',
    inject(sessionId) {
      injectCalls(sessionId)
      return {
        readMode: () => Promise.resolve(true),
        hooks: { counter },
      }
    },
    component: PotetoRow,
  })

  const pluginOptions = createPicker(host, { locked: () => locked })
  cleanups.push(() => pluginOptions.dispose())

  expect(host.bridgeRegistrations.length).toBe(1)
  const bridge = host.mountBridge('sess-1')
  const footer = document.createElement('div')
  document.body.appendChild(footer)
  const rows = pluginOptions.rows()
  expect(rows.map(node => node.getAttribute(MODEL_PLUGIN_OPTION_ID_ATTRIBUTE))).toEqual(['pstack-poteto-mode'])
  for (const row of rows) footer.appendChild(row)
  await settle()

  expect(bridge.hostContainer.childNodes.length).toBe(0)
  expect(footer.textContent).toBe('pstack.poteto:label|on|workspace-main|42|host-theme|open')

  host.projectionSource('potetoMode').set({ enabled: false })
  counter.set(99)
  await settle()
  expect(footer.textContent).toBe('pstack.poteto:label|off|workspace-main|99|host-theme|open')

  // Refreshing locked state keeps the cached inject callback identity intact.
  locked = true
  pluginOptions.refresh()
  await settle()
  expect(footer.textContent).toBe('pstack.poteto:label|off|workspace-main|99|host-theme|locked')
  expect(injectCalls).toHaveBeenCalledTimes(1)
  expect(new Set(receivedReadModes).size).toBe(1)
})

test('opens the requested keyed pane in the host session and returns focus to its option', async () => {
  const host = createSlotHost('sess-pane')
  const footer = document.body.appendChild(document.createElement('div'))
  const display = document.body.appendChild(document.createElement('div'))
  const trigger = document.body.appendChild(document.createElement('button'))

  host.addEntry(MODEL_OPTIONS_SLOT_KEY, {
    options: { id: 'details' },
    component({ openPane }: Pick<HostModelMenuOptionProps, 'openPane'>) {
      return React.createElement('button', {
        [MODEL_MENU_PANE_ATTRIBUTE]: 'fixture-pane',
        onClick: () => openPane({ key: 'fixture-pane', title: 'Session details' }),
      }, 'Details')
    },
  })
  host.addEntry(MODEL_PANE_SLOT_KEY, {
    options: { key: 'different-pane' },
    component() { return React.createElement('div', null, 'Unrelated pane') },
  })
  host.addEntry(MODEL_PANE_SLOT_KEY, {
    options: { key: 'fixture-pane' },
    locale: 'test.pane',
    component({ sessionId, t, dismiss }: Pick<HostModelMenuControls, 'dismiss'> & { sessionId: string, t: (key: string) => string }) {
      return React.createElement('button', { autoFocus: true, onClick: dismiss }, `${t('label')} ${sessionId}`)
    },
  })

  const pluginOptions = createPicker(host, {
    displayPane(pane) {
      footer.hidden = pane !== null
      display.replaceChildren(...(pane === null ? [] : [pane]))
      return true
    },
    dismiss() {
      pluginOptions.closePane()
      footer.hidden = true
    },
    restoreFocus() { trigger.focus() },
  })
  cleanups.push(() => pluginOptions.dispose())
  for (const row of pluginOptions.rows()) footer.appendChild(row)
  host.mountBridge('sess-pane')
  await settle()

  const option = footer.querySelector('button')!
  option.focus()
  option.click()
  await settle()
  const pane = display.querySelector('[role="group"][aria-label="Session details"]')
  expect(pane).not.toBeNull()
  expect(display.textContent).toContain('test.pane:label sess-pane')
  expect(display.textContent).not.toContain('Unrelated pane')
  expect(footer.hidden).toBe(true)
  const [back, initialFocus] = pane?.querySelectorAll<HTMLButtonElement>('button') ?? []
  expect(document.activeElement).toBe(initialFocus)
  expect(back?.textContent).toBe(modelPickerCopy('pluginPaneBack'))
  back?.click()
  await settle()
  expect(display.childNodes.length).toBe(0)
  expect(footer.hidden).toBe(false)
  expect(document.activeElement).toBe(option)
  option.click()
  await settle()
  display.querySelectorAll<HTMLButtonElement>('button')[1]?.click()
  expect(display.childNodes.length).toBe(0)
  expect(footer.hidden).toBe(true)
  expect(document.activeElement).toBe(trigger)
})

test('speed returns to its row only after a successful selection in the same pane', async () => {
  const host = createSlotHost('speed')
  const footer = document.body.appendChild(document.createElement('div'))
  const display = document.body.appendChild(document.createElement('div'))
  let selection = Promise.withResolvers<{ ok: boolean }>()
  const requests: string[] = []
  host.addEntry(MODEL_OPTIONS_SLOT_KEY, {
    options: { id: MODEL_SPEED_PANE },
    component({ openPane, locked }: HostModelMenuOptionProps) {
      return React.createElement('button', {
        [MODEL_MENU_PANE_ATTRIBUTE]: MODEL_SPEED_PANE, disabled: locked,
        onClick: () => openPane({ key: MODEL_SPEED_PANE, title: 'Speed' }),
      }, 'Speed')
    },
  })
  host.addEntry(MODEL_PANE_SLOT_KEY, {
    options: { key: MODEL_SPEED_PANE },
    inject: () => ({ select(speed: string) { requests.push(speed); return selection.promise } }),
    component({ select }: { select(speed: string): Promise<unknown> }) {
      return React.createElement('button', { onClick: () => select('fast') }, 'Fast')
    },
  })
  let locked = false
  const picker = createPicker(host, {
    schedule: () => queueMicrotask(() => picker.refresh()),
    locked: () => locked,
    displayPane(pane, beside) {
      if (pane) expect(beside).toBe(footer.querySelector('button'))
      display.replaceChildren(...(pane ? [pane] : []))
      return true
    },
  })
  cleanups.push(() => picker.dispose())
  footer.append(...picker.rows())
  host.mountBridge('speed')
  await settle()
  const speed = footer.querySelector('button')!
  speed.click()
  await settle()
  expect(display.textContent).toBe('Fast')
  const choose = () => display.querySelector('button')!.click()
  choose()
  selection.resolve({ ok: false })
  await settle()
  expect(display.textContent).toBe('Fast')

  selection = Promise.withResolvers()
  choose()
  picker.closePane(true)
  speed.click()
  await settle()
  selection.resolve({ ok: true })
  await settle()
  expect(display.textContent).toBe('Fast')

  selection = Promise.withResolvers()
  choose()
  locked = true
  picker.refresh()
  await settle()
  expect(speed.disabled).toBe(true)
  locked = false
  selection.resolve({ ok: true })
  await settle()
  expect(requests).toEqual(['fast', 'fast', 'fast'])
  expect(display.childElementCount).toBe(0)
  expect(document.activeElement).toBe(speed)
})

test('deduplicates multiple bridge mounts for the same session and hands over on unmount', async () => {
  const host = createSlotHost('sess-dup')
  let mounts = 0
  function TrackedRow() {
    React.useEffect(() => {
      mounts += 1
      return () => { mounts -= 1 }
    }, [])
    return React.createElement('span', null, 'single-row')
  }
  host.addEntry(MODEL_OPTIONS_SLOT_KEY, { options: { id: 'tracked' }, component: TrackedRow })

  const pluginOptions = createPicker(host)
  cleanups.push(() => pluginOptions.dispose())

  const footer = document.createElement('div')
  document.body.appendChild(footer)
  expect(host.bridgeRegistrations.length).toBe(1)
  for (const row of pluginOptions.rows()) footer.appendChild(row)

  const first = host.mountBridge('sess-dup')
  const second = host.mountBridge('sess-dup')
  await settle()
  expect(footer.textContent).toBe('single-row')
  expect(mounts).toBe(1)

  first.unmount()
  await settle()
  expect(footer.textContent).toBe('single-row')
  expect(mounts).toBe(1)

  second.unmount()
  await settle()
  expect(mounts).toBe(0)
})

test('isolates failing rows and dynamic slot updates, and ref-counts bridge teardown across pickers', async () => {
  const host = createSlotHost('sess-err')
  // cost: D92 — the isolation check reads the warning's call count; silencing it keeps the run's output clean.
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  cleanups.push(() => warn.mockRestore())

  const wake = vi.fn()
  const firstPicker = createPicker(host, { schedule: wake })
  const secondPicker = createPicker(host)
  cleanups.push(() => firstPicker.dispose())
  cleanups.push(() => secondPicker.dispose())

  expect(host.bridgeRegistrations.length).toBe(1)

  const beforeSig = firstPicker.signature()
  host.addEntry(MODEL_OPTIONS_SLOT_KEY, {
    options: { id: 'broken-inject' },
    inject() { throw new Error('inject boom') },
    component: () => React.createElement('span', null, 'never'),
  } as HostSlotRegistration)
  host.addEntry(MODEL_OPTIONS_SLOT_KEY, {
    options: { id: 'healthy' },
    component: () => React.createElement('span', null, 'still-here'),
  } as HostSlotRegistration)
  expect(wake).toHaveBeenCalledTimes(2)
  expect(firstPicker.signature()).not.toBe(beforeSig)

  const footer = document.createElement('div')
  document.body.appendChild(footer)
  for (const row of firstPicker.rows()) footer.appendChild(row)
  host.mountBridge('sess-err')
  await settle()

  expect(footer.querySelector(`[${MODEL_PLUGIN_OPTION_ID_ATTRIBUTE}="broken-inject"]`)?.childNodes.length).toBe(0)
  expect(footer.querySelector(`[${MODEL_PLUGIN_OPTION_ID_ATTRIBUTE}="healthy"]`)?.textContent).toBe('still-here')
  expect(warn).toHaveBeenCalled()

  // Disposing one picker keeps the shared bridge alive; disposing the last removes it.
  firstPicker.dispose()
  expect(host.bridgeRegistrations.length).toBe(1)
  secondPicker.dispose()
  expect(host.bridgeRegistrations.length).toBe(0)
})
