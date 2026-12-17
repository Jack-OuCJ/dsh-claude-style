import type { MascotLevel, MascotMoment } from './mascot-signals'

/*
 * The mascot's state machine, kept apart from the player so that the
 * decisions run on a plain object and a clock: the player owns the nodes, the
 * animations and the one timer, and asks these functions what to do.
 */

export type PlayMode = 'loop' | 'once'

export interface MascotPick {
  key: string
  mode: PlayMode
  priority: number
}

export interface MascotStage {
  sessionId: string | null
  level: MascotLevel | null
  moment: (MascotLevel & { until: number }) | null
  queued: MascotMoment | null
  reaction: { key: string, mode: PlayMode, fresh: boolean, seekMs?: number } | null
  extra: string | null
  waking: boolean
  asleep: boolean
  dozing: boolean
  quietSince: number
  nextExtraAt: number
  current: (MascotPick & { start: number, done?: boolean, exitAt?: number }) | null
  animation: Animation | null
  timer: ReturnType<typeof setTimeout> | null
  clicks: number[]
  press: { id: number, x: number, y: number, lifted: boolean } | null
}

/**
 * What the stage's decisions read from outside the stage: the character's
 * idle extras, whether an extra may start now (the motion choice and the
 * page's visibility), and the dice that space and pick them.
 */
export interface StageSurroundings {
  extras: string[]
  extrasAllowed: boolean
  random: () => number
  /** A once animation played on the way to sleep (a yawn), when the character draws one. */
  doze?: string
  /**
   * One round of the idle loop and how long its first frame — the resting
   * pose every extra starts from — lasts. An extra starts only while idle
   * shows that frame, so it never jumps out of a breath.
   */
  idleRound?: { ms: number, restMs: number }
}

/** A level state that just took the stage holds it this long against an equal or lower one. */
export const MIN_SHOW_MS = 1000
/** The quiet spell before the mascot dozes off. */
export const SLEEP_AFTER_MS = 60000
/** The quiet spell between two idle extras. */
export const EXTRA_MIN_MS = 20000
export const EXTRA_SPAN_MS = 20000
/** Moments hold for two rounds of their animation, as Clawd's auto-return does. */
export const MOMENTS: Record<MascotMoment, MascotLevel & { holdMs: number }> = {
  error: { state: 'error', animation: 'error', priority: 8, holdMs: 4800 },
  attention: { state: 'attention', animation: 'happy', priority: 5, holdMs: 5200 },
}
/** A reaction outranks every state: it answers the reader's own hand. */
export const REACTION_PRIORITY = 10

/**
 * One object for everything the mascot does on a page, replaced whole when it
 * leaves the page: the fields reset together, so none can be forgotten.
 * @param now - where the quiet spell starts.
 */
export function freshStage(now: number): MascotStage {
  return {
    /** The followed session id, or null on the home page. */
    sessionId: null,
    level: null,
    /** The moment on screen, and the lesser one that waits for it to end. */
    moment: null,
    queued: null,
    reaction: null,
    extra: null,
    waking: false,
    asleep: false,
    /** The doze animation is playing: sleep follows when it ends, unless the reader came back. */
    dozing: false,
    /** Where the quiet spell starts: the reader's last pointer move or key, or the mascot's last work. */
    quietSince: now,
    nextExtraAt: 0,
    /** The animation on screen: `{ key, mode, priority, start, done? }`. */
    current: null,
    /** The WAAPI animation playing on the strip; null while a still frame is pinned. */
    animation: null,
    timer: null,
    clicks: [],
    press: null,
  }
}

function startMoment(stage: MascotStage, name: MascotMoment, now: number) {
  const next = MOMENTS[name]
  stage.moment = { state: next.state, animation: next.animation, priority: next.priority, until: now + next.holdMs }
}

/**
 * A moment happened. One that outranks the moment on screen (or equals it)
 * takes over now; a lesser one waits its turn — a turn that finishes right
 * after a tool failed still celebrates once the shake is over.
 * @returns whether the moment took the stage now.
 */
export function takeMoment(stage: MascotStage, name: MascotMoment, now: number) {
  if (stage.moment !== null && now < stage.moment.until && stage.moment.priority > MOMENTS[name].priority) {
    stage.queued = name
    return false
  }
  startMoment(stage, name, now)
  return true
}

export function decideStage(stage: MascotStage, now: number, level: MascotLevel, around: StageSurroundings): MascotPick {
  if (stage.moment !== null && now >= stage.moment.until) {
    stage.moment = null
    if (stage.queued !== null) startMoment(stage, stage.queued, now)
    stage.queued = null
  }
  if (stage.reaction !== null) return { key: stage.reaction.key, mode: stage.reaction.mode, priority: REACTION_PRIORITY }
  const held = stage.moment
  const pick = held !== null && held.priority >= level.priority ? held : level
  if (pick.state !== 'idle') {
    stage.asleep = false
    stage.waking = false
    stage.dozing = false
    stage.extra = null
    stage.nextExtraAt = 0
    // Work on screen is no quiet spell: the minute to sleep starts when it ends.
    stage.quietSince = now
    return { key: pick.animation, mode: 'loop', priority: pick.priority }
  }
  const restingPick: MascotPick = { key: 'idle', mode: 'loop', priority: 1 }
  if (!stage.asleep && !stage.dozing && now - stage.quietSince >= SLEEP_AFTER_MS) {
    if (around.doze === undefined || !around.extrasAllowed) {
      stage.asleep = true
      stage.extra = null
    } else if (stage.extra === null) {
      // The doze waits for idle's resting frame like an extra does; an extra
      // already playing finishes first, and its end brings the doze here.
      const wait = restWait(stage, now, around)
      if (wait > 0) {
        stage.nextExtraAt = now + wait
        return restingPick
      }
      stage.extra = around.doze
      stage.dozing = true
    }
  }
  if (stage.asleep) return { key: 'sleeping', mode: 'loop', priority: 1 }
  if (stage.waking) return { key: 'waking', mode: 'once', priority: 1 }
  // A character with no idle extras drawn never takes one: picking from an
  // empty list would put `undefined` on stage, a key no sheet answers.
  if (stage.extra === null && around.extrasAllowed && around.extras.length > 0) {
    if (stage.nextExtraAt === 0) stage.nextExtraAt = now + EXTRA_MIN_MS + around.random() * EXTRA_SPAN_MS
    else if (now >= stage.nextExtraAt) {
      const wait = restWait(stage, now, around)
      if (wait > 0) stage.nextExtraAt = now + wait
      else stage.extra = around.extras[Math.floor(around.random() * around.extras.length)]
    }
  }
  if (stage.extra !== null) return { key: stage.extra, mode: 'once', priority: 1 }
  return restingPick
}

/**
 * How long until the idle loop on screen is back on its resting first frame:
 * 0 while it shows that frame, or when idle is not what plays (an extra that
 * just ended rests on the same pose).
 */
function restWait(stage: MascotStage, now: number, around: StageSurroundings) {
  const current = stage.current
  const round = around.idleRound
  if (round === undefined || round.ms <= 0 || current === null || current.key !== 'idle' || current.mode !== 'loop') return 0
  const phase = (now - current.start) % round.ms
  return phase < round.restMs ? 0 : round.ms - phase
}

export function finishStage(stage: MascotStage, key: string, now: number, random: () => number, endedAsleep = false) {
  // A fresh reaction has not played yet: the one ending is its predecessor.
  if (stage.reaction !== null && stage.reaction.key === key && !stage.reaction.fresh) {
    stage.reaction = key === 'drag-lift' && stage.press?.lifted ? { key: 'drag', mode: 'loop', fresh: true } : null
  }
  if (stage.extra === key) {
    stage.extra = null
    stage.nextExtraAt = now + EXTRA_MIN_MS + random() * EXTRA_SPAN_MS
    // The doze ends in sleep, unless the reader came back while it played.
    if (stage.dozing) {
      stage.dozing = false
      stage.asleep = now - stage.quietSince >= SLEEP_AFTER_MS
      // Some yawns have already reached the sleeping pose when input resumes.
      if (endedAsleep && !stage.asleep) stage.waking = true
    }
  }
  if (key === 'waking') stage.waking = false
}

/**
 * Whether the animation on screen may give way to `next` now. A state that
 * just arrived is not pushed off by an equal or lower one within MIN_SHOW_MS,
 * so thinking and typing do not flicker; a once animation and a reaction give
 * way the moment something else is asked for.
 */
export function switchSettles(stage: MascotStage, next: MascotPick, now: number) {
  const current = stage.current
  if (current === null || current.mode !== 'loop') return true
  // Releasing starts the spring immediately while the dangling hands lower.
  if (current.key === 'drag' && current.exitAt !== undefined && next.key === 'drag-land') return now >= current.exitAt
  if (current.priority === REACTION_PRIORITY || next.priority === REACTION_PRIORITY) return true
  if (current.exitAt !== undefined) return now >= current.exitAt
  return next.priority > current.priority || now - current.start >= MIN_SHOW_MS
}

/**
 * The next moment a time-based decision can flip — a moment's hold ending, a
 * deferred switch settling, a once animation's last frame (backstop for its
 * `finished`), the quiet minute to sleep, the next idle extra — or Infinity
 * when none waits.
 * @param waitSettle - a switch was put off by switchSettles.
 * @param playMs - how long one round of an animation lasts.
 */
export function nextDecisionAt(stage: MascotStage, now: number, waitSettle: boolean, playMs: (key: string) => number) {
  let at = Infinity
  if (stage.moment !== null) at = Math.min(at, stage.moment.until)
  // An exit still has to resume its loop if the requested state changed back.
  if (stage.current?.exitAt !== undefined) {
    if (stage.current.exitAt > now) at = Math.min(at, stage.current.exitAt)
  } else if (waitSettle && stage.current !== null) at = Math.min(at, stage.current.start + MIN_SHOW_MS)
  if (stage.current !== null && stage.current.mode === 'once' && stage.current.done !== true) {
    at = Math.min(at, stage.current.start + playMs(stage.current.key))
  }
  // Past the quiet minute and still awake, the doze or the extra before it is
  // what the stage waits on: its own end, or the resting frame (nextExtraAt).
  if (!stage.asleep && stage.level !== null && stage.level.state === 'idle' && now < stage.quietSince + SLEEP_AFTER_MS) {
    at = Math.min(at, stage.quietSince + SLEEP_AFTER_MS)
  }
  if (stage.extra === null && stage.nextExtraAt > now) at = Math.min(at, stage.nextExtraAt)
  return at
}
