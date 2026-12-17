/**
 * The mascot's stage: which animation plays now — a reaction to the reader's
 * poke, a moment (an error, a call for attention), the level of the work, a
 * nap after a quiet minute, or an idle extra — and when the next decision is due.
 *
 * @capability mascot
 * @features mascot
 * @risk The mascot flickers between animations, ignores the reader's poke, never wakes for new work, or the page keeps a timer running while nothing can change.
 */
import { expect, test } from 'vitest'
import fc from 'fast-check'
import { EXTRA_MIN_MS, EXTRA_SPAN_MS, MIN_SHOW_MS, MOMENTS, REACTION_PRIORITY, SLEEP_AFTER_MS, decideStage, finishStage, freshStage, nextDecisionAt, switchSettles, takeMoment } from '@dsh-claude-style/client/pure'
import type { MascotLevel, MascotStage, StageSurroundings } from '@dsh-claude-style/client/pure'

const IDLE: MascotLevel = { state: 'idle', animation: 'idle', priority: 1 }
const THINKING: MascotLevel = { state: 'thinking', animation: 'thinking', priority: 2 }
const WORKING: MascotLevel = { state: 'working', animation: 'typing', priority: 3 }
const NOTIFICATION: MascotLevel = { state: 'notification', animation: 'notification', priority: 7 }

/** Surroundings with fixed dice: an extra waits the shortest spell and the first extra is picked. */
const around = (extrasAllowed = true): StageSurroundings => ({ extras: ['blink', 'stretch'], extrasAllowed, random: () => 0 })

/** Put a pick on screen at `now`, as the player does when it shows one. */
function show(stage: MascotStage, level: MascotLevel, now: number) {
  const pick = decideStage(stage, now, level, around())
  stage.current = { ...pick, start: now }
  return pick
}

test('a moment outranks a lower level, and the level comes back when its hold ends', () => {
  const stage = freshStage(0)
  expect(takeMoment(stage, 'attention', 100)).toBe(true)
  expect(decideStage(stage, 200, THINKING, around()).key).toBe('happy')
  expect(decideStage(stage, 100 + MOMENTS.attention.holdMs, THINKING, around()).key).toBe('thinking')
})

test('a level above the moment shows over it', () => {
  const stage = freshStage(0)
  takeMoment(stage, 'attention', 0)
  expect(decideStage(stage, 10, NOTIFICATION, around()).key).toBe('notification')
})

test('a lesser moment waits behind a greater one, then takes its own full hold', () => {
  const stage = freshStage(0)
  takeMoment(stage, 'error', 0)
  expect(takeMoment(stage, 'attention', 1000)).toBe(false)
  expect(decideStage(stage, 2000, IDLE, around()).key).toBe('error')
  const ended = MOMENTS.error.holdMs
  expect(decideStage(stage, ended, IDLE, around()).key).toBe('happy')
  expect(stage.moment!.until).toBe(ended + MOMENTS.attention.holdMs)
})

test('a reaction outranks everything until it has played', () => {
  const stage = freshStage(0)
  takeMoment(stage, 'error', 0)
  stage.reaction = { key: 'poke-left', mode: 'once', fresh: true }
  expect(decideStage(stage, 10, NOTIFICATION, around())).toEqual({ key: 'poke-left', mode: 'once', priority: REACTION_PRIORITY })
  // Its predecessor ending does not end a reaction that has not been shown yet.
  finishStage(stage, 'poke-left', 20, () => 0)
  expect(stage.reaction).not.toBeNull()
  stage.reaction!.fresh = false
  finishStage(stage, 'poke-left', 30, () => 0)
  expect(stage.reaction).toBeNull()
})

test('a quiet minute puts it to sleep, work wakes it, and a wake plays once', () => {
  const stage = freshStage(0)
  expect(decideStage(stage, SLEEP_AFTER_MS - 1, IDLE, around(false)).key).toBe('idle')
  expect(decideStage(stage, SLEEP_AFTER_MS, IDLE, around(false)).key).toBe('sleeping')
  expect(decideStage(stage, SLEEP_AFTER_MS + 5, WORKING, around()).key).toBe('typing')
  expect(stage.asleep).toBe(false)
  expect(stage.quietSince).toBe(SLEEP_AFTER_MS + 5)
  stage.waking = true
  expect(decideStage(stage, SLEEP_AFTER_MS + 10, IDLE, around())).toEqual({ key: 'waking', mode: 'once', priority: 1 })
  finishStage(stage, 'waking', SLEEP_AFTER_MS + 20, () => 0)
  expect(stage.waking).toBe(false)
})

test('an idle extra waits its spell, plays once, and spaces the next one out', () => {
  const stage = freshStage(0)
  expect(decideStage(stage, 0, IDLE, around()).key).toBe('idle')
  expect(stage.nextExtraAt).toBe(EXTRA_MIN_MS)
  expect(decideStage(stage, EXTRA_MIN_MS - 1, IDLE, around()).key).toBe('idle')
  expect(decideStage(stage, EXTRA_MIN_MS, IDLE, around())).toEqual({ key: 'blink', mode: 'once', priority: 1 })
  finishStage(stage, 'blink', EXTRA_MIN_MS + 500, () => 1)
  expect(stage.extra).toBeNull()
  expect(stage.nextExtraAt).toBe(EXTRA_MIN_MS + 500 + EXTRA_MIN_MS + EXTRA_SPAN_MS)
})

test('no extra starts while extras are held back', () => {
  const stage = freshStage(0)
  decideStage(stage, 0, IDLE, around(false))
  expect(stage.nextExtraAt).toBe(0)
})

test('a character with no idle extras stays on idle instead of asking for an undefined key', () => {
  const stage = freshStage(0)
  const none: StageSurroundings = { extras: [], extrasAllowed: true, random: () => 0 }
  for (const now of [0, EXTRA_MIN_MS, EXTRA_MIN_MS + EXTRA_SPAN_MS, SLEEP_AFTER_MS - 1]) {
    expect(decideStage(stage, now, IDLE, none)).toEqual({ key: 'idle', mode: 'loop', priority: 1 })
  }
  expect(stage.extra).toBeNull()
  // No extra timer is armed: the next decision is the quiet minute to sleep.
  stage.level = IDLE
  expect(nextDecisionAt(stage, EXTRA_MIN_MS, false, () => 0)).toBe(SLEEP_AFTER_MS)
})

test('a state that just arrived holds against an equal or lower one for a moment', () => {
  const stage = freshStage(0)
  show(stage, WORKING, 0)
  const thinking = decideStage(stage, 10, THINKING, around())
  expect(switchSettles(stage, thinking, 10)).toBe(false)
  expect(switchSettles(stage, thinking, MIN_SHOW_MS)).toBe(true)
  const notification = decideStage(stage, 10, NOTIFICATION, around())
  expect(switchSettles(stage, notification, 10)).toBe(true)
})

test('the next decision is the earliest moment something can flip', () => {
  const stage = freshStage(0)
  stage.level = IDLE
  expect(nextDecisionAt(stage, 0, false, () => 400)).toBe(SLEEP_AFTER_MS)
  takeMoment(stage, 'attention', 100)
  expect(nextDecisionAt(stage, 100, false, () => 400)).toBe(100 + MOMENTS.attention.holdMs)
  stage.current = { key: 'poke-left', mode: 'once', priority: REACTION_PRIORITY, start: 200 }
  expect(nextDecisionAt(stage, 200, false, () => 400)).toBe(600)
  stage.current = { key: 'thinking', mode: 'loop', priority: 2, start: 300 }
  expect(nextDecisionAt(stage, 300, true, () => 400)).toBe(300 + MIN_SHOW_MS)
  stage.moment = null
  stage.asleep = true
  expect(nextDecisionAt(stage, 300, false, () => 400)).toBe(Infinity)
})

test('the next decision is never in the past', () => {
  const level = fc.constantFrom(IDLE, THINKING, WORKING, NOTIFICATION)
  fc.assert(fc.property(fc.array(fc.tuple(level, fc.integer({ min: 0, max: 30000 })), { minLength: 1, maxLength: 20 }), (steps) => {
    const stage = freshStage(0)
    let now = 0
    for (const [next, gap] of steps) {
      now += gap
      stage.level = next
      show(stage, next, now)
      expect(nextDecisionAt(stage, now, false, () => 400)).toBeGreaterThanOrEqual(now)
    }
  }))
})

/** Surroundings of a character whose idle loop lasts 4000ms and rests 400ms on its first frame, and who yawns before sleep. */
const dozy = (extrasAllowed = true): StageSurroundings => ({ ...around(extrasAllowed), doze: 'yawn', idleRound: { ms: 4000, restMs: 400 } })

test('an idle extra waits for the idle loop to come back to its resting frame', () => {
  const stage = freshStage(0)
  stage.current = { key: 'idle', mode: 'loop', priority: 1, start: 0 }
  decideStage(stage, 0, IDLE, dozy())
  // The spell is over mid-breath: the extra is put off to the next round's first frame.
  const due = EXTRA_MIN_MS + 1500
  stage.nextExtraAt = due
  expect(decideStage(stage, due, IDLE, dozy()).key).toBe('idle')
  expect(stage.nextExtraAt).toBe(Math.ceil(due / 4000) * 4000)
  stage.level = IDLE
  expect(nextDecisionAt(stage, due, false, () => 4000)).toBe(stage.nextExtraAt)
  expect(decideStage(stage, stage.nextExtraAt + 10, IDLE, dozy()).key).toBe('blink')
})

test('a doze plays on the way to sleep, and sleep follows when it ends', () => {
  const stage = freshStage(0)
  stage.level = IDLE
  stage.current = { key: 'idle', mode: 'loop', priority: 1, start: 0 }
  // The quiet minute ends mid-breath: the doze waits for the resting frame.
  const late = SLEEP_AFTER_MS + 1000
  expect(decideStage(stage, late, IDLE, dozy()).key).toBe('idle')
  expect(nextDecisionAt(stage, late, false, () => 4000)).toBe(SLEEP_AFTER_MS + 4000)
  expect(decideStage(stage, SLEEP_AFTER_MS + 4000, IDLE, dozy())).toEqual({ key: 'yawn', mode: 'once', priority: 1 })
  stage.current = { key: 'yawn', mode: 'once', priority: 1, start: SLEEP_AFTER_MS + 4000 }
  expect(nextDecisionAt(stage, SLEEP_AFTER_MS + 4000, false, () => 3000)).toBe(SLEEP_AFTER_MS + 7000)
  finishStage(stage, 'yawn', SLEEP_AFTER_MS + 7000, () => 0)
  expect(stage.asleep).toBe(true)
  expect(decideStage(stage, SLEEP_AFTER_MS + 7000, IDLE, dozy()).key).toBe('sleeping')
})

test.each([false, true])('a reader back during a doze wakes it from its actual final pose (ended asleep: %s)', endedAsleep => {
  const stage = freshStage(0)
  expect(decideStage(stage, SLEEP_AFTER_MS, IDLE, dozy()).key).toBe('yawn')
  stage.quietSince = SLEEP_AFTER_MS + 500
  finishStage(stage, 'yawn', SLEEP_AFTER_MS + 3000, () => 0, endedAsleep)
  expect(stage.asleep).toBe(false)
  if (endedAsleep) {
    expect(decideStage(stage, SLEEP_AFTER_MS + 3000, IDLE, dozy()).key).toBe('waking')
    finishStage(stage, 'waking', SLEEP_AFTER_MS + 3000, () => 0)
  }
  expect(decideStage(stage, SLEEP_AFTER_MS + 3000, IDLE, dozy()).key).toBe('idle')
})

test('without motion the doze is skipped and sleep comes straight away', () => {
  const stage = freshStage(0)
  expect(decideStage(stage, SLEEP_AFTER_MS, IDLE, dozy(false)).key).toBe('sleeping')
})

test('an extra playing when the quiet minute ends finishes before the doze', () => {
  const stage = freshStage(0)
  stage.level = IDLE
  stage.extra = 'blink'
  stage.current = { key: 'blink', mode: 'once', priority: 1, start: SLEEP_AFTER_MS - 1000 }
  expect(decideStage(stage, SLEEP_AFTER_MS, IDLE, dozy()).key).toBe('blink')
  expect(nextDecisionAt(stage, SLEEP_AFTER_MS, false, () => 3000)).toBe(SLEEP_AFTER_MS + 2000)
  finishStage(stage, 'blink', SLEEP_AFTER_MS + 2000, () => 0)
  expect(decideStage(stage, SLEEP_AFTER_MS + 2000, IDLE, dozy()).key).toBe('yawn')
})
