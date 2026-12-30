import { MODEL_SPEED_PANE } from '@dsh-claude-style/contracts/services'
import type { HostModelDirectory, HostSlotRegistration } from '@dsh-claude-style/contracts/services'
import { MODEL_SPEED_PROJECTION, speedSelectionLocked } from '@dsh-claude-style/contracts/model-speed'
import type { HostSpeedFailure, HostSpeedModel, HostSpeedPane, HostSpeedProjection, HostSpeedRoute, HostSpeedSnapshot, Speed } from '@dsh-claude-style/contracts/model-speed'
import { currentSessionId, hostLocale } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { ModelCatalog } from '../../shared/model-catalog'
import { sessionProjectionFaces } from '../../shared/session-projections'
import { sameModel } from './level-one'

export type { Speed } from '@dsh-claude-style/contracts/model-speed'

interface Target {
  sessionId: string
  directory: HostModelDirectory
  entry: HostSlotRegistration
  current: HostSpeedRoute
}

function sameTarget(a: Target, b: Target) {
  return a.sessionId === b.sessionId && a.directory === b.directory && a.entry === b.entry && sameModel(a.current, b.current)
}

/** The two buttons submit through the same session-bound action as the host speed pane (D43). */
export function createSpeedCycle(options: {
  ctx: HostContext
  modelCatalog: ModelCatalog
  paneEntry(key: string): HostSlotRegistration | undefined
  schedule(): void
  notice(message: string): void
  locked?(): boolean
}) {
  const { ctx, modelCatalog, schedule, notice } = options
  const queue: Array<{ target: Target, speed: Speed, pick?: () => void }> = []
  const unprojected = new WeakMap<HostModelDirectory, { target: Target, projection: HostSpeedProjection, speeds: Speed[] }>()
  const submitted = new WeakSet<HostSpeedRoute>()
  const rejectedEfforts = new WeakSet<HostSpeedRoute>()
  let painted: Target | null | undefined
  let stopWaiting: (() => void) | undefined
  let disposed = false

  function confirmed(target: Target, projection: HostSpeedProjection, speeds: readonly Speed[], saved?: Speed): Speed {
    const { directory } = target
    const value = projection.speed && speeds.includes(projection.speed) ? projection.speed : 'standard'
    const previous = unprojected.get(directory)
    const waiting = previous && sameTarget(target, previous.target) ? previous.speeds : []
    if (previous && previous.projection !== projection) {
      const echoed = waiting.indexOf(value)
      waiting.splice(0, echoed < 0 ? waiting.length : echoed + 1)
    }
    if (saved && (waiting.length || value !== saved)) waiting.push(saved)
    const latest = waiting.at(-1)
    if (latest && speeds.includes(latest)) {
      unprojected.set(directory, { target, projection, speeds: waiting })
      return latest
    }
    unprojected.delete(directory)
    return value
  }

  function resolve(sessionId: string, directory: HostModelDirectory) {
    const entry = options.paneEntry(MODEL_SPEED_PANE)
    const snapshot = directory.store?.getSnapshot() as HostSpeedSnapshot | undefined
    if (!entry || !snapshot?.current) return null
    const model = modelCatalog.current(snapshot)?.model as HostSpeedModel | undefined
    const speeds = model?.speeds
    if (!speeds || speeds.length < 2 || !speeds.includes('standard')) return null
    const face = sessionProjectionFaces(ctx, sessionId, [MODEL_SPEED_PROJECTION])?.[MODEL_SPEED_PROJECTION]
    const projection = face?.getSnapshot() as HostSpeedProjection | undefined
    const { current, pending } = snapshot
    if (!projection || (projection.next && !sameModel(projection.next, current))) return null
    const pane = entry.inject?.(sessionId) as HostSpeedPane | undefined
    if (!pane?.speedSelectable || pane.hooks?.modelSpeedDirectory !== directory.store || typeof pane.select !== 'function') return null
    const target = { sessionId, directory, entry, current }
    const disabled = speedSelectionLocked(snapshot, submitted)
      || (currentSessionId(ctx) === sessionId && options.locked?.() === true)
    return { target, pane, projection, speeds, disabled, pending }
  }

  function shown() {
    if (disposed) return null
    const sessionId = currentSessionId(ctx)
    const directory = modelCatalog.directory()
    if (sessionId === null || !directory) return null
    const state = resolve(sessionId, directory)
    if (!state) return null
    const { target, speeds } = state
    const saved = confirmed(target, state.projection, speeds)
    const latest = queue.findLast(request => sameTarget(request.target, target))
    const speed = latest && speeds.includes(latest.speed) ? latest.speed : saved
    return { ...state, disabled: state.disabled || !!latest?.pick, speed, next: speeds[(speeds.indexOf(speed) + 1) % speeds.length] }
  }

  function refresh(target: Target) {
    try {
      const state = resolve(target.sessionId, target.directory)
      return state && sameTarget(state.target, target) ? state : null
    } catch (error) {
      // The pane can lose its session scope between presses. Isolate that lookup from the next session (D12).
      console.warn('dsh-claude-style: cannot refresh the queued speed selection', error)
      return null
    }
  }

  function paneText(entry: HostSlotRegistration | undefined) {
    return entry?.locale ? hostLocale(ctx)?.bind(entry.locale) : undefined
  }

  function failure(pane: HostSpeedPane, entry: HostSlotRegistration, error: HostSpeedFailure) {
    if (error.code === 'session/writer-held') return pane.modelText('error.sessionInUse')
    const t = paneText(entry)
    if (t && error.code === 'model-selection/stale-model') return t('error.speedStale')
    if (t && error.code === 'model-selection/unsupported-speed') return t('error.speedUnsupported')
    return pane.modelText('error.action', { message: `${error.code}: ${error.message}` })
  }

  // Two sessions on the same route share a default. Keep their saves in click order, including
  // presses already accepted by a session that has since left the screen.
  async function drain(first?: NonNullable<ReturnType<typeof shown>>) {
    while (queue.length) {
      const { target, speed } = queue[0]
      const state = target === first?.target ? first : refresh(target)
      if (!state || !state.speeds.includes(speed)) {
        queue.shift()
        continue
      }
      // A second session may share this model's default. Wait for an actual
      // settlement or loss of the binding, never infer failure from a new click.
      if (state.pending && state.pending.speed === undefined && sameModel(state.pending, target.current)
        && !rejectedEfforts.has(state.pending)) {
        const stop = state.pane.hooks.modelSpeedDirectory.subscribe(() => {
          if (stopWaiting !== stop) return
          stop()
          stopWaiting = undefined
          queueMicrotask(() => { void drain() })
        })
        stopWaiting = stop
        return
      }
      if (state.disabled) {
        queue.shift()
        schedule()
        continue
      }
      const selection = { ...state.target.current, speed }
      submitted.add(selection)
      let accepted = false
      let message: string | undefined
      try {
        const result = await state.pane.select(selection)
        accepted = result?.ok === true
        if (result?.ok === false) message = failure(state.pane, target.entry, result.error)
      } catch (error) {
        // The pane leaves rejection feedback to the caller. One refused press must not strand later ones (D12).
        message = state.pane.modelText('error.action', { message: error instanceof Error ? error.message : String(error) })
      }
      if (disposed) return
      const pick = queue.shift()?.pick
      const now = refresh(target)
      if (now) {
        if (accepted) confirmed(target, now.projection, now.speeds, speed)
        else if (message !== undefined && currentSessionId(ctx) === target.sessionId) notice(message)
        if (currentSessionId(ctx) === target.sessionId && !now.disabled) pick?.()
      }
      schedule()
    }
  }

  return {
    trackEffort(selection: HostSpeedRoute, pending: Promise<unknown>) {
      // The host reports the failure, but a rejected RPC leaves pending intact
      // and sends no directory notification to wake a waiting selection (D3).
      pending.catch(() => {
        if (disposed) return
        rejectedEfforts.add(selection)
        if (stopWaiting) {
          stopWaiting()
          stopWaiting = undefined
          void drain()
        }
      })
    },
    label(speed: Speed): string | undefined {
      return paneText(painted?.entry)?.(`speed.${speed}`)
    },
    // Changing the route before the last speed RPC would make the host reject that press as stale.
    deferPick(directory: HostModelDirectory, pick: () => void) {
      const last = queue.findLast(item => item.target.directory === directory)
      if (!last || !painted || !sameTarget(painted, last.target)) return false
      last.pick = pick
      schedule()
      return true
    },
    read() {
      if (stopWaiting && !refresh(queue[0].target)) {
        stopWaiting()
        stopWaiting = undefined
        void drain()
      }
      const state = shown()
      painted = state?.target ?? null
      if (!state) return null
      const { speed, next, disabled } = state
      return { speed, next, disabled }
    },
    activate() {
      const state = shown()
      if (!state || state.disabled || painted === null || (painted && !sameTarget(painted, state.target))) return
      queue.push({ target: state.target, speed: state.next })
      if (queue.length === 1 || stopWaiting) {
        stopWaiting?.()
        stopWaiting = undefined
        void drain(state)
      }
      schedule()
    },
    dispose() {
      disposed = true
      queue.length = 0
      painted = null
      stopWaiting?.()
      stopWaiting = undefined
    },
  }
}
