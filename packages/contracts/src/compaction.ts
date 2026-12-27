/**
 * Where automatic compaction fires, and what a manual request answers (D100).
 *
 * The compaction seam's `/compact` command and its step-boundary listener share one
 * policy: the backend fires at a fraction of the model's window, capped by the
 * pressure budget. Through Alpha.1 that budget excluded the request output.
 * The rail states the same figure so a reader sees the distance the host works to,
 * and it is computed here rather than inside either half so a spec can pin it.
 */

/** The policy members the pressure threshold is made of. */
export interface CompactionPolicy {
  /** Fraction of the window pressure is measured against. */
  thresholdRatio?: unknown
  /** Room kept free above the trigger. */
  headroomTokens?: unknown
  /** RC.1 fits the summary inside the remaining room after it computes pressure. */
  fitSummary?: boolean
  minSummaryTokens?: unknown
  summarizationProvider?: unknown
  maxTokens?: unknown
}

/** Everything the arithmetic needs from one session. */
export interface CompactionInputs {
  /** The route's context window in tokens. */
  contextWindow?: unknown
  /** Output tokens the latest request reserved for itself. */
  reservedOutput?: unknown
  /** The backend's policy for the routed model, or null when it states none. */
  policy?: CompactionPolicy | null
}

const positive = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null

const nonNegative = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null

/**
 * The tokens a session may hold before automatic compaction runs.
 *
 * @param inputs - the window, the request's own output reservation, and the policy.
 * @returns the threshold in tokens, or null when the host states no usable policy
 *   (no ratio, no window, or a reservation that leaves no pressure budget).
 */
export function compactionThreshold(inputs: CompactionInputs): number | null {
  const window = positive(inputs.contextWindow)
  const ratio = positive(inputs.policy?.thresholdRatio)
  if (window === null || ratio === null || ratio > 1) return null
  const headroom = nonNegative(inputs.policy?.headroomTokens) ?? 0
  const policy = inputs.policy
  const reserved = policy?.fitSummary ? 0 : nonNegative(inputs.reservedOutput) ?? nonNegative(policy?.maxTokens) ?? 0
  const pressureBudget = window - reserved - headroom
  if (pressureBudget <= 0) return null
  const threshold = Math.floor(Math.min(window * ratio, pressureBudget))
  if (policy?.fitSummary && !policy.summarizationProvider) {
    // compaction-basic refuses the route if the summary cannot fit (D100).
    const room = window - threshold
    const cap = positive(policy.maxTokens) ?? 65_536
    const minimum = positive(policy.minSummaryTokens) ?? Math.min(16_384, cap)
    if (Math.min(cap, Math.floor(room - Math.min(32_768, room / 4))) < minimum) return null
  }
  return threshold
}

/** What stopped a manual compaction, in the terms the rail can name itself. */
export type CompactionFailure =
  /** The session has no live agent to compact. */
  | 'no-agent'
  /** The host offers no compaction command and no readable backend. */
  | 'unavailable'

/** The compact route's answer. */
export interface PanelCompactAnswer {
  ok?: boolean
  /** What stopped the request, when the rail can name it without the host's words. */
  code?: CompactionFailure
  /** The host's own sentence about the attempt, when it answered with one. */
  text?: string
  error?: string
}

/** Isolated compaction groups expose no policy, so the rail uses the host generation's defaults (D100). */
export const LEGACY_COMPACTION_POLICY: CompactionPolicy = { thresholdRatio: 0.8, headroomTokens: 65_536 }
export const DEFAULT_COMPACTION_POLICY: CompactionPolicy = { thresholdRatio: 0.9, headroomTokens: 32_768, fitSummary: true }
