/**
 * The reasoning levels' strength scale, and the matching of a wanted level to
 * the levels one model offers.
 *
 * The effort slider orders its ladder by this scale (features/effort/ladder.ts),
 * and the model picker reads it to carry a level across a model switch and to
 * start a blank session on the reader's default (features/model/default-effort.ts).
 */
import { DEFAULT_EFFORT_LAST, DEFAULT_EFFORT_MODEL } from '@dsh-claude-style/contracts/prefs'

/**
 * Effort id to strength, larger being stronger; `none` and `off` rank lowest.
 *
 * The ids are the host's adapters' and the OpenAI protocol's, plus the
 * provider-private `light` (TRAE's weakest) and `on` (Raccoon's thinking-on,
 * which carries no strength of its own and ranks with `high`).
 */
export const EFFORT_STRENGTH: Readonly<Record<string, number>> = Object.freeze({
  none: 0,
  off: 0,
  minimal: 1,
  light: 2,
  low: 3,
  medium: 4,
  high: 5,
  on: 5,
  xhigh: 6,
  max: 7,
  ultra: 8,
})

/** Whether the level's strength is known. */
export function isRankedEffort(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(EFFORT_STRENGTH, id)
}

/** A model's reasoning descriptor: the levels it offers, and the level it uses when none is named. */
export interface EffortReasoning {
  defaultEffort?: string
  efforts: { id: string, name: string }[]
}

/**
 * The level a model takes when a strength is asked of it: the level itself when
 * the model offers it, otherwise the offered ranked level closest in strength,
 * the stronger of two equally close ones. A level that switches reasoning off
 * answers only a request for no reasoning, so asking for the weakest thinking
 * never turns thinking off.
 *
 * @param reasoning - the model's reasoning descriptor.
 * @param wanted - the level asked for; undefined asks for the model's own default.
 * @returns the level to select, or undefined for the model's own default: asked
 *   for nothing, or no ranked level the model offers answers the request.
 */
export function nearestEffort(reasoning: EffortReasoning, wanted: string | undefined): string | undefined {
  if (wanted === undefined) return undefined
  if (reasoning.efforts.some(level => level.id === wanted)) return wanted
  if (!isRankedEffort(wanted)) return undefined
  const strength = EFFORT_STRENGTH[wanted]
  let best: string | undefined
  let bestGap = Infinity
  for (const level of reasoning.efforts) {
    if (!isRankedEffort(level.id)) continue
    if ((EFFORT_STRENGTH[level.id] === 0) !== (strength === 0)) continue
    const gap = Math.abs(EFFORT_STRENGTH[level.id] - strength)
    const stronger = best !== undefined && EFFORT_STRENGTH[level.id] > EFFORT_STRENGTH[best]
    if (gap < bestGap || (gap === bestGap && stronger)) {
      best = level.id
      bestGap = gap
    }
  }
  return best
}

/**
 * The level a selection carries onto a model under the reader's default-effort
 * preference (DEFAULT_EFFORTS): `last` carries the level in force, `model`
 * leaves the model on its own default, and a strength id asks for that rung.
 *
 * @param reasoning - the target model's reasoning descriptor; undefined for a
 *   model that declares no reasoning levels.
 * @param preference - the stored `defaultEffort` value.
 * @param carried - the level in force before the selection.
 * @returns the level to select, or undefined for the model's own default.
 */
export function startingEffort(reasoning: EffortReasoning | undefined, preference: string, carried: string | undefined): string | undefined {
  if (reasoning === undefined || preference === DEFAULT_EFFORT_MODEL) return undefined
  return nearestEffort(reasoning, preference === DEFAULT_EFFORT_LAST ? carried : preference)
}
