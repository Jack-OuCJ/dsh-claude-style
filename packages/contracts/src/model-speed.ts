/**
 * Model picker and effort popover speed controls (features/model/speed-cycle.ts, D3, D43).
 * Checked against olumi models and the DSH model directory at 0.4.0-rc.1.
 */
import type { HostModelCatalogSnapshot, HostModelDirectory, HostModelEntry, HostModelSelectionProjection, HostText } from './services'

export type Speed = 'standard' | 'fast' | 'ultrafast'
export type HostSpeedRoute = NonNullable<HostModelCatalogSnapshot['current']>

/** The catalog owns the ordered cycle for each provider/model pair. */
export interface HostSpeedModel extends HostModelEntry {
  speeds?: readonly Speed[]
}

/** Session projection frames may trail a successful RPC or cover several selections. */
export const MODEL_SPEED_PROJECTION = 'modelSelection'
export interface HostSpeedProjection extends HostModelSelectionProjection {
  next: HostSpeedRoute | null
  speed?: Speed
}

/**
 * ModelDirectory.select publishes the submitted object itself before awaiting the RPC.
 * A rejection can leave pending set. Disposing the session need not publish another frame.
 */
export interface HostSpeedSnapshot extends HostModelCatalogSnapshot {
  pending: (HostSpeedRoute & { speed?: Speed }) | null
}

/** Saving a default reloads the catalog. While loading, retained routes and tiers remain selectable. */
export function speedSelectionLocked({ status, pending }: HostSpeedSnapshot, submitted: WeakSet<HostSpeedRoute>): boolean {
  const selecting = pending != null || status === 'selecting'
  return status === 'idle' || (selecting && (!pending || !submitted.has(pending)))
}

export interface HostSpeedFailure { code: string, message: string }
export type HostSpeedResult = { ok: true, value?: void } | { ok: false, error: HostSpeedFailure } | undefined

/**
 * The model-speed pane's inject(sessionId) identifies the directory by its shared store.
 * select resolves that session's directory again with caller-owned feedback. The host saves
 * its default separately; the result confirms only the session choice. The generic action can
 * return undefined for an unavailable session. The pane's locale owns the speed.<tier> labels.
 */
export interface HostSpeedPane {
  hooks: { modelSpeedDirectory: NonNullable<HostModelDirectory['store']> }
  speedSelectable: boolean
  modelText: HostText
  select(selection: HostSpeedRoute & { speed: Speed }): Promise<HostSpeedResult>
}
