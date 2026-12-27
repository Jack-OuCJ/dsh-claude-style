import type { IncomingMessage, ServerResponse } from 'node:http'
import { hasStandardNamespace, legacyRuntime } from '@dsh-claude-style/contracts/runtime'

/**
 * Minimal DSH loader context types (D73); the host ships no types for them.
 * `get` returns undefined for missing services and callers handle that boundary (D12).
 */

export interface DshContext {
  get(name: string): any
  provide?(name: string, service: object): () => void
  /** Wait for services and hand back a scope that declares them. */
  inject?(deps: string[], run: (scope: DshScope) => void): void
  logger?: { warn?(message: string): void, info?(message: string): void, error?(message: string): void }
  /** Run a function and drop its disposals with this generation. */
  effect?(run: () => void): void
  /** Listen for one host event; the listener drops with this generation. */
  on?(name: string, listener: (...args: any[]) => void, options?: { prepend?: boolean }): unknown
  /** The loader fiber, which carries the entry that mounted this half. */
  fiber?: { entry?: DshEntry }
}

export interface DshEntry {
  id?: unknown
  options?: unknown
}

export function legacyHost(ctx: DshContext): boolean {
  const profile = ctx.get('profileContext') as { runtimeVersion?: string } | undefined
  return legacyRuntime(profile?.runtimeVersion, hasStandardNamespace(ctx))
}

export type HostConfigSource = Record<string, unknown> | undefined

/** Loader wraps volatile fields in live accessors. A bare entry still carries raw values (D73). */
export function readField(ctx: DshContext, config: HostConfigSource, key: string): unknown {
  const source = config ?? (ctx.fiber?.entry?.options as { config?: unknown } | undefined)?.config
  if (source === null || typeof source !== 'object' || !(key in source)) return undefined
  const value = (source as Record<string, unknown>)[key]
  if (value !== null && typeof value === 'object' && typeof (value as { get?: unknown }).get === 'function') {
    return (value as { get(): unknown }).get()
  }
  return value
}

export interface DshScope extends DshContext {
  webServer?: DshWebServer
  settings?: DshSettings
  skills?: {
    registerProvider?(create: (control: { signal: AbortSignal, invalidate(): void }) => DshSkillProvider): () => void
  }
  /** Run a function and drop it with this generation, naming it in the host's log. */
  effect(run: () => void, name?: string): void
}

/**
 * A lease pins prepared logs until `dispose()`, and it must be released when the
 * observation ends. `events` is the host's frozen array.
 */
export interface DshSessionObservation {
  readonly events: readonly unknown[]
  dispose(): void
}

interface DshSkillSummary {
  name: string
  description: string
  invocation: { modelInvocable: boolean, userInvocable: boolean }
  source: 'bundled'
  provider: string
}

interface DshSkillProvider {
  name: string
  list(): Promise<(DshSkillSummary & { rank: number, locator: string })[]>
  get(candidate: unknown, options: { signal?: AbortSignal }): Promise<(DshSkillSummary & { content: string }) | undefined>
}

/** The host's settings domain, as the half configures it. */
interface DshSettings {
  configure(options: { auto?: boolean }, fiber?: unknown): unknown
}

/** The host's web server service, as the half registers routes on it. */
interface DshWebServer {
  /** Register one route; a path another plugin holds is refused by throwing, and the answer disposes it. */
  register(options: DshRoute): unknown
}

/** Authenticated peer scope handed to route handlers by hosts that fence routes in `webServer`. */
export interface DshPeerScope {
  readonly principal?: { readonly kind?: string }
  readonly signal?: AbortSignal
}

/** One route registration: the path it answers, how paths match, and its handler. */
export interface DshRoute {
  path: string
  /** `prefix` matches every path under `path`; a route without it matches the path alone. */
  kind?: string
  handler: (req: DshRequest, res: DshResponse, peer?: DshPeerScope) => void | Promise<void>
}

export type DshRequest = IncomingMessage

export type DshResponse = ServerResponse
