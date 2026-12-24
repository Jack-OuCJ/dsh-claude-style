/**
 * The engine's host access surface, kept as one import path for every feature:
 * element seats (./host-seats), chat readings (./host-chat) and service
 * accessors (./host-services), with the shared shapes in ./host-types (D3).
 */
import type { HostSlotsService } from '@dsh-claude-style/contracts/services'

export type { HostContext, HostFiber, HostText } from './host-types'
export * from './host-seats'
export * from './host-chat'
export * from './host-services'

/** The raw ledger retains the host's priority-zero entry while the skin owns the winning seat (D3, D43). */
export function hostFilePathResolver(slots: HostSlotsService, seat: string, key: string, sessionId: string) {
  const entry = slots.entries?.(seat).find(({ options }) => options.key === key && (options.priority ?? 0) === 0)
  const resolve = entry?.inject?.(sessionId).resolveFilePath
  return typeof resolve === 'function' ? resolve : undefined
}
