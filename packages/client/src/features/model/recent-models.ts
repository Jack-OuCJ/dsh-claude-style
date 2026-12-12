import { pruneRecentModels, rememberRecentModel, RECENT_MODELS_MAX } from './level-one'
import type { RecentModel } from './level-one'
import type { HostModelGroup } from '@dsh-claude-style/contracts/services'

/**
 * The recently used models the picker's first level lists, kept in browser
 * storage beside the provider groups' fold state (rows.ts): a reading memory
 * of this browser, not a setting the reader edits.
 */
const RECENT_MODELS_KEY = 'dsh-claude-style:recent-models'

/** The stored list, read once per page and on every card open (another window may have written it). */
let recents: RecentModel[] | null = null

function parseRecentModels(stored: string | null): RecentModel[] {
  if (stored === null) return []
  const parsed: unknown = JSON.parse(stored)
  if (!Array.isArray(parsed)) throw new Error('recent models are not a list')
  const out: RecentModel[] = []
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null) throw new Error('a recent model is not an object')
    const { provider, model } = entry as Record<string, unknown>
    if (typeof provider !== 'string' || typeof model !== 'string') throw new Error('a recent model lacks its provider or model id')
    out.push({ provider, model })
  }
  return out.slice(0, RECENT_MODELS_MAX)
}

/** Re-read the stored list. */
export function reloadRecentModels(): void {
  try {
    recents = parseRecentModels(localStorage.getItem(RECENT_MODELS_KEY))
  } catch (error) {
    // The picker must keep working when storage is unavailable or damaged; the
    // list then starts over from the model in force (D12).
    console.warn('dsh-claude-style: could not read the recent models:', error)
    recents = []
  }
}

/** The recent models, most recent first. */
export function readRecentModels(): readonly RecentModel[] {
  if (recents === null) reloadRecentModels()
  return recents!
}

function storeRecentModels(next: RecentModel[]): void {
  recents = next
  try {
    localStorage.setItem(RECENT_MODELS_KEY, JSON.stringify(next))
  } catch (error) {
    // The list in memory still follows the use; only its persistence is lost (D12).
    console.warn('dsh-claude-style: could not save the recent models:', error)
  }
}

function sameList(a: readonly RecentModel[], b: readonly RecentModel[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i].provider !== b[i].provider || a[i].model !== b[i].model) return false
  return true
}

/**
 * Record the model in force and drop the models their provider no longer
 * offers. Writes only when the list changed, so a settled pass stores nothing.
 * @returns whether the list changed.
 */
export function noteRecentModel(used: RecentModel | null, groups: HostModelGroup[]): boolean {
  const before = readRecentModels()
  let next = pruneRecentModels(before, groups)
  if (used !== null) next = rememberRecentModel(next, used)
  if (sameList(before, next)) return false
  storeRecentModels(next)
  return true
}

/** One string for the render signatures. */
export function recentModelsSignature(): string {
  return readRecentModels().map(recent => `${recent.provider}/${recent.model}`).join(',')
}
