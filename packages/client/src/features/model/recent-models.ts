import { pruneRecentModels, rememberRecentModel, RECENT_MODELS_MAX, sameModel } from './level-one'
import type { RecentModel } from './level-one'
import type { HostModelGroup } from '@dsh-claude-style/contracts/services'

const RECENT_MODELS_KEY = 'dsh-claude-style:recent-models'
// The five-entry list alone cannot distinguish a removed model from one the
// picker has never seen, especially when restoring a session after a reload.
const REMOVED_MODELS_KEY = 'dsh-claude-style:removed-recent-models'

/** Paint from memory. Opening the card and editing the list both re-read the
 * browser's copy: a different window can remove a row between any two uses. */
let recents: RecentModel[] | null = null
let removed: RecentModel[] = []
let unsaved = false

function parseRecentModels(stored: string | null): RecentModel[] {
  if (stored === null) return []
  const parsed: unknown = JSON.parse(stored)
  if (!Array.isArray(parsed)) throw new Error('recent models are not a list')
  const out: RecentModel[] = []
  const seen = new Set<string>()
  for (const entry of parsed) {
    if (typeof entry !== 'object' || entry === null) throw new Error('a recent model is not an object')
    const { provider, model } = entry as Record<string, unknown>
    if (typeof provider !== 'string' || typeof model !== 'string') throw new Error('a recent model lacks its provider or model id')
    const key = JSON.stringify([provider, model])
    if (!seen.has(key)) out.push({ provider, model })
    seen.add(key)
  }
  return out
}

/** Re-read the stored list. */
export function reloadRecentModels(): readonly RecentModel[] {
  if (unsaved && recents !== null) return recents
  try {
    const stored = parseRecentModels(localStorage.getItem(RECENT_MODELS_KEY))
    removed = parseRecentModels(localStorage.getItem(REMOVED_MODELS_KEY))
    recents = stored.filter(item => !removed.some(entry => sameModel(entry, item))).slice(0, RECENT_MODELS_MAX)
  } catch (error) {
    // The picker must keep working when storage is unavailable or damaged; the
    // list then starts over from the model in force (D12).
    console.warn('dsh-claude-style: could not read the recent models:', error)
    recents ??= []
  }
  return recents
}

/** The recent models, most recent first. */
export function readRecentModels(): readonly RecentModel[] {
  return recents ?? reloadRecentModels()
}

function storeRecentModels(next: RecentModel[], exclusions = removed): void {
  recents = next
  const changed = unsaved || !sameList(removed, exclusions)
  removed = exclusions
  try {
    localStorage.setItem(RECENT_MODELS_KEY, JSON.stringify(next))
    if (changed) localStorage.setItem(REMOVED_MODELS_KEY, JSON.stringify(removed))
    unsaved = false
  } catch (error) {
    // The list in memory still follows the use; only its persistence is lost (D12).
    unsaved = true
    console.warn('dsh-claude-style: could not save the recent models:', error)
  }
}

function sameList(a: readonly RecentModel[], b: readonly RecentModel[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!sameModel(a[i], b[i])) return false
  return true
}

/**
 * Record the model in force and drop the models their provider no longer
 * offers. Writes only when the list changed, so a settled pass stores nothing.
 * @returns whether the list changed.
 */
export function noteRecentModel(used: RecentModel | null, groups: HostModelGroup[]): boolean {
  // A settled scheduler pass cannot change the list unless a catalog entry
  // disappeared. Avoid synchronous storage reads on every frame (D40).
  if (used === null && recents !== null && pruneRecentModels(recents, groups).length === recents.length) return false
  const before = reloadRecentModels()
  let next = pruneRecentModels(before, groups)
  if (used !== null && !removed.some(item => sameModel(item, used))) next = rememberRecentModel(next, used)
  if (sameList(before, next)) return false
  storeRecentModels(next)
  return true
}

export function removeRecentModel(item: RecentModel): number {
  const before = reloadRecentModels()
  const index = before.findIndex(entry => sameModel(entry, item))
  if (index !== -1) storeRecentModels(before.filter((_, i) => i !== index), [...removed, item])
  return index
}

/** A successful explicit pick restores at the front; Undo restores the stored
 * index, which includes rows a still-loading provider cannot currently draw. */
export function restoreRecentModel(item: RecentModel, index = 0): void {
  const before = reloadRecentModels()
  const next = before.filter(entry => !sameModel(entry, item))
  next.splice(index, 0, item)
  const exclusions = removed.filter(entry => !sameModel(entry, item))
  if (sameList(before, next) && exclusions.length === removed.length) return
  storeRecentModels(next.slice(0, RECENT_MODELS_MAX), exclusions)
}

/** One string for the render signatures. */
export function recentModelsSignature(): string {
  return JSON.stringify(readRecentModels())
}
