import { buildElement } from '@dsh-claude-style/engine/dom'
import { MODEL_MENU_PANE_ATTRIBUTE, MODEL_PLUGIN_OPTION_ID_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'
import { currentSessionId } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { HostSlotRegistration, HostSlotsService } from '@dsh-claude-style/contracts/services'
import { activeLocale } from '../../core/i18n'
import { acquireSlotBridge } from './slot-bridge'
import type { BridgeCell } from './slot-bridge'
import { copy } from './copy'

/** The host's list slot under the model and effort rows of its own model menu. */
export const MODEL_OPTIONS_SLOT_KEY = 'conversation.input.model.options'
const MODEL_PANE_SLOT_KEY = 'conversation.input.model.pane'

/** Entries of that slot the picker draws itself: the host's Agent Teams row is team-mode.ts. */
const DRAWN_BY_PICKER = new Set(['agent-team'])

type OptionEntry = HostSlotRegistration & { options: { id: string } }

/** One written row: the container the picker placed and the cell drawn into it. */
interface WrittenRow {
  node: HTMLElement
  serial: number
}

/** The keyed slot and accessible name supplied by the option's openPane call (D43). */
interface ModelPaneRef {
  key: string
  title: string
}

/**
 * The rows other plugins hand to the host's model menu
 * (`conversation.input.model.options`). The skin's picker replaces that menu, so
 * each entry is drawn through the slot bridge (slot-bridge.ts): a portal from
 * the composer's overlay seat into the container the picker's footer built,
 * carrying the full `SessionStandardProps` and `GlobalStandardProps` kit
 * alongside the menu's own controls (`locked`, `dismiss`, `reportFailure`,
 * `openPane`), `entry.inject(sessionId)` and `t`.
 *
 * A keyed detail pane rides the same bridge with the shared menu controls.
 */
export function createPluginOptions(options: {
  ctx: HostContext
  /** The slot registry from the scope that injected it (D75), or null while the host serves none. */
  slots(): HostSlotsService | null
  /** Whether the seat refuses changes right now (a model selection is in flight). */
  locked(): boolean
  /** Close the picker's cards. */
  dismiss(): void
  /** Show a notice from the menu owner. */
  notice(text: string): void
  /** Swap the card between the option list and a connected detail pane. */
  displayPane(pane: HTMLElement | null): boolean
  /** Focus the model trigger when the invoking row is gone or disabled. */
  restoreFocus(): void
  /** The scheduler wake-up asked for when registrations change. */
  schedule?: () => void
}) {
  const { ctx } = options
  const schedule = options.schedule ?? (() => {})
  const bridge = acquireSlotBridge(ctx, schedule)
  const written = new Map<string, WrittenRow>()
  let serial = 0
  // Open pane state lasts only as long as the card and its session.
  let activePane: { cell: BridgeCell, sessionId: string, locale: string } | null = null

  /** Both slots share stable callbacks and the current interaction lock. */
  const controls = {
    dismiss: options.dismiss,
    reportFailure(message: string) { options.notice(message) },
  }

  function menuProps() {
    return { ...controls, locked: options.locked() }
  }

  function optionProps() {
    return { ...menuProps(), openPane }
  }

  const sinkId = bridge.attach({
    key: MODEL_OPTIONS_SLOT_KEY,
    sessionId: currentSessionId(ctx),
    locale: activeLocale(),
    props: optionProps(),
    cells: [],
  })
  const paneSinkId = bridge.attach({
    key: MODEL_PANE_SLOT_KEY,
    sessionId: null,
    locale: activeLocale(),
    props: menuProps(),
    cells: [],
  })

  function paneEntry(key: string) {
    return options.slots()?.entriesOfSlot(MODEL_PANE_SLOT_KEY)
      .find(entry => entry.options.key === key && entry.component !== undefined)
  }

  function closePane(restoreFocus = false): boolean {
    if (activePane === null) return false
    const { key } = activePane.cell
    activePane = null
    bridge.publish(paneSinkId, { cells: [], sessionId: null })
    options.displayPane(null)
    if (restoreFocus) {
      for (const { node } of written.values()) {
        const rows = node.querySelectorAll<HTMLButtonElement>(`button[${MODEL_MENU_PANE_ATTRIBUTE}]:not(:disabled)`)
        const row = Array.from(rows).find(button => button.getAttribute(MODEL_MENU_PANE_ATTRIBUTE) === key)
        if (row?.isConnected === true) {
          row.focus()
          return true
        }
      }
      options.restoreFocus()
    }
    return true
  }

  function openPane({ key, title }: ModelPaneRef): void {
    const sessionId = currentSessionId(ctx)
    if (sessionId === null || options.locked()) return
    const entry = paneEntry(key)
    if (entry === undefined) {
      options.notice(copy('pluginPaneUnavailable'))
      return
    }
    const pane = buildElement('div', 'dsh-claude-model-plugin-pane')
    pane.setAttribute('role', 'group')
    pane.setAttribute('aria-label', title)
    pane.tabIndex = -1
    const back = buildElement('button', 'dsh-claude-model-cell')
    back.type = 'button'
    back.textContent = copy('pluginPaneBack')
    back.addEventListener('click', () => closePane(true))
    const node = buildElement('div', 'dsh-claude-model-plugin-pane-content')
    pane.append(back, node)
    if (!options.displayPane(pane)) return
    // Once connected, a contribution can move initial focus in its React commit.
    pane.focus()
    const locale = activeLocale()
    const cell = { key, serial: ++serial, entry, node, props: {} }
    activePane = { cell, sessionId, locale }
    bridge.publish(paneSinkId, { sessionId, locale, cells: [cell], props: menuProps() })
  }

  /** The entries to draw, in the order the host's menu draws them. */
  function entries(): OptionEntry[] {
    const slots = options.slots()
    if (slots === null || currentSessionId(ctx) === null) return []
    const listed: OptionEntry[] = []
    for (const entry of slots.entriesOfSlot(MODEL_OPTIONS_SLOT_KEY)) {
      const id = entry.options.id
      if (id === undefined || DRAWN_BY_PICKER.has(id) || entry.component === undefined) continue
      listed.push(entry as OptionEntry)
    }
    return listed
  }

  return {
    /** What the footer's layout depends on: the session, slot revision and the entries drawn for it. */
    signature(): string {
      const sessionId = currentSessionId(ctx)
      const ids: string[] = []
      for (const entry of entries()) ids.push(entry.options.id)
      return `${sessionId ?? ''}:${bridge.revision(MODEL_OPTIONS_SLOT_KEY)}:${ids.join(',')}`
    },
    /** The row containers for the footer; entries that left are detached and unmounted. */
    rows(): HTMLElement[] {
      const listed = entries()
      const kept = new Set<string>()
      const cells: BridgeCell[] = []
      const elements: HTMLElement[] = []
      for (const entry of listed) {
        const id = entry.options.id
        kept.add(id)
        let row = written.get(id)
        if (row === undefined) {
          const node = buildElement('div', 'dsh-claude-model-plugin-option')
          node.setAttribute(MODEL_PLUGIN_OPTION_ID_ATTRIBUTE, id)
          row = { node, serial: ++serial }
          written.set(id, row)
        }
        cells.push({ key: id, serial: row.serial, entry, node: row.node, props: {} })
        elements.push(row.node)
      }
      for (const [id, row] of written) {
        if (kept.has(id)) continue
        row.node.remove()
        written.delete(id)
      }
      bridge.publish(sinkId, { sessionId: currentSessionId(ctx), locale: activeLocale(), props: optionProps(), cells })
      return elements
    },
    /** Refresh the shared lock, and remove a detail pane when its session or registration leaves. */
    refresh() {
      const sessionId = currentSessionId(ctx)
      const locale = activeLocale()
      bridge.publish(sinkId, { sessionId, locale, props: optionProps() })
      if (activePane === null) return
      if (sessionId !== activePane.sessionId || locale !== activePane.locale || paneEntry(activePane.cell.key) !== activePane.cell.entry) {
        closePane()
        return
      }
      bridge.publish(paneSinkId, { props: menuProps() })
    },
    closePane,
    dispose() {
      closePane()
      bridge.dispose()
      for (const row of written.values()) row.node.remove()
      written.clear()
    },
  }
}
