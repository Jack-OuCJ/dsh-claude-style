import { currentSessionId, hostSessions } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import { DEFAULT_EFFORT_LAST } from '../../constants'
import { readPrefs } from '../../core/prefs'
import { startingEffort } from '../../shared/effort-strength'
import type { ModelCatalog } from '../../shared/model-catalog'

/** One complete selection as the session's directory takes it. */
export interface ModelSelection {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface DefaultEffortOptions {
  ctx: HostContext
  modelCatalog: ModelCatalog
  /** Hand a selection to the session's directory (model-picker.ts::commitSelection). */
  commit(selection: ModelSelection): void
  /** Wake the scheduler; the session list's arrival asks for the pass that reads it. */
  schedule(): void
  /**
   * Whether this picker governs the page's current session. A picker mounted
   * over another plugin's directory (external-model-picker.ts) carries the
   * level on a model switch and leaves blank sessions to the page's own picker.
   */
  ownsSession: boolean
}

/**
 * The reader's default reasoning level (the `defaultEffort` preference).
 *
 * The host keeps one default selection and overwrites it with every selection
 * a session makes, and a model switch that names no level drops the session to
 * the new model's own default. This module puts the reader's choice on the two
 * moments a level is decided without the slider: a model switch, and a session
 * the host has never prompted (its list summary marks it `blank`). The blank
 * session takes the level once per session in this generation, so a level the
 * reader then nudges on the slider stands.
 */
export function createDefaultEffort(options: DefaultEffortOptions) {
  const { ctx, modelCatalog, commit, schedule, ownsSession } = options
  /** Sessions whose starting level has been decided in this generation. */
  const decided = new Set<string>()
  let stopList: (() => void) | null = null

  /**
   * The selection a model pick commits. Re-picking the model in force keeps its
   * level; another model takes the level the preference asks for, matched to
   * the rungs that model offers (ladder.ts::startingEffort).
   */
  function selectionFor(provider: string, model: string): ModelSelection {
    const selection: ModelSelection = { provider, model }
    const snap = modelCatalog.snapshot()
    const current = snap === null ? null : snap.current
    if (current !== null && current.provider === provider && current.model === model) {
      if (current.reasoningEffort !== undefined) selection.reasoningEffort = current.reasoningEffort
      return selection
    }
    let reasoning
    for (const group of snap === null ? [] : snap.groups) {
      if (group.id !== provider) continue
      reasoning = group.models.find(entry => entry.id === model)?.reasoning
    }
    const carried = modelCatalog.effort(snap)?.effective
    const effort = startingEffort(reasoning, readPrefs().defaultEffort, carried)
    if (effort !== undefined) selection.reasoningEffort = effort
    return selection
  }

  /**
   * Observe the session list once the host serves it: a blank session can
   * resolve its catalog before the list names it blank, and nothing else wakes
   * the pass that reads the summary when it arrives.
   */
  function watchList() {
    if (stopList !== null) return
    const list = hostSessions(ctx)?.list
    if (list === undefined) return
    stopList = list.subscribe(() => {
      const id = currentSessionId(ctx)
      if (id !== null && !decided.has(id)) schedule()
    })
  }

  /** The pass's check: give a blank session the preferred level once its catalog names the seat. */
  function sync() {
    if (!ownsSession) return
    const preference = readPrefs().defaultEffort
    if (preference === DEFAULT_EFFORT_LAST) return
    const sessionId = currentSessionId(ctx)
    if (sessionId === null || decided.has(sessionId)) return
    watchList()
    const summary = hostSessions(ctx)?.list.getSnapshot().byId[sessionId]
    if (summary === undefined) return
    if (summary.blank !== true) {
      decided.add(sessionId)
      return
    }
    // The level is read off the session's own directory, settled: a snapshot
    // standing in from the load or a selection round trip names the seat
    // before the host's answer for this session is in.
    modelCatalog.directory()
    if (modelCatalog.inFlight()) return
    const snap = modelCatalog.snapshot()
    const seat = modelCatalog.current(snap)
    if (snap === null || snap.current === null || seat === null) return
    decided.add(sessionId)
    const reasoning = seat.model.reasoning
    if (reasoning === undefined) return
    // The model's own default is named outright when the model declares one: a
    // selection that names no level on the model already seated keeps the level
    // in force. Only a model whose default is the provider's own leaves it out.
    const level = startingEffort(reasoning, preference, undefined) ?? reasoning.defaultEffort
    if (level === modelCatalog.effort(snap)?.effective) return
    commit({
      provider: snap.current.provider,
      model: snap.current.model,
      ...level === undefined ? {} : { reasoningEffort: level },
    })
  }

  function dispose() {
    if (stopList !== null) stopList()
    stopList = null
    decided.clear()
  }

  return { selectionFor, sync, dispose }
}
