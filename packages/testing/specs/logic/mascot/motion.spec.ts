/**
 * @capability mascot
 * @features mascot
 * @risk Claude girl's state changes cut a loop short or wait forever, and a repeated poke or a quick release can replay the wrong gesture.
 */
import { expect, test } from 'vitest'
import { CLAUDE_GIRL_SHEETS, REACTION_PRIORITY, actionCycles, beginMascotExit, finishStage, freshStage, mascotDragTarget, nextDecisionAt, pokeSeekMs, switchSettles } from '@dsh-claude-style/client/pure'
import type { MascotStage } from '@dsh-claude-style/client/pure'

const work = { key: 'typing', mode: 'loop', priority: 3 } as const
const idle = { key: 'idle', mode: 'loop', priority: 1 } as const
const poke = { key: 'poke-left', mode: 'once', priority: REACTION_PRIORITY } as const
const playMs = (key: string) => CLAUDE_GIRL_SHEETS[key].durs.reduce((sum, ms) => sum + ms, 0)

test('every entry and sustained pose has a paced route to rest within 300ms', () => {
  for (const [key, range] of Object.entries({ ...actionCycles, idle: null, sleeping: null })) {
    const { durs } = CLAUDE_GIRL_SHEETS[key]
    const [start, end] = range ?? [0, durs.length - 1]
    const period = durs.slice(start, end + 1).reduce((sum, ms) => sum + ms, 0)
    let elapsed = 0
    for (let frame = 0; frame <= end; frame++) {
      const repeating = frame >= start
      if (frame === start) elapsed = period * 2
      const current: NonNullable<MascotStage['current']> = { ...work, key, start: 0 }
      const next = key === 'drag' ? { ...poke, key: 'drag-land' } : idle
      const exit = beginMascotExit(current, next, 2000, elapsed + durs[frame] / 2, repeating)!
      expect(exit[0]).toEqual({ frame, at: 0 })
      if (range && repeating) expect(exit.length).toBeGreaterThanOrEqual(3)
      for (let index = 1; index < exit.length; index++) {
        const beat = exit[index].at - exit[index - 1].at
        expect(beat).toBeGreaterThanOrEqual(66)
        expect(beat).toBeLessThanOrEqual(83)
        expect(exit[index].frame).not.toBe(exit[index - 1].frame)
        expect(durs[exit[index].frame]).toBeDefined()
      }
      expect([0, durs.length - 1]).toContain(exit.at(-1)!.frame)
      expect(current.exitAt! - 2000).toBe(exit.at(-1)!.at)
      expect(current.exitAt! - 2000).toBeLessThanOrEqual(300)
      elapsed += durs[frame]
    }
  }
})

test('thinking stays on the cheek poses, with a separate lowering arc from every blink phase', () => {
  const { durs } = CLAUDE_GIRL_SHEETS.thinking
  expect(actionCycles.thinking).toEqual([5, 11])
  let elapsed = 0
  for (let frame = 5; frame <= 11; frame++) {
    const exit = beginMascotExit({ ...work, key: 'thinking', start: 0 }, work, 2000, elapsed, true)!
    expect(exit.map(step => step.frame)).toEqual([frame, 12, 13, 14, 15])
    elapsed += durs[frame]
  }
})

test('the minimum hold and changing targets share the original deadline; gestures bypass it', () => {
  const stage = freshStage(0)
  stage.current = { ...work, start: 0 }
  const now = 1
  beginMascotExit(stage.current, idle, now, now)
  const due = nextDecisionAt(stage, now, true, playMs)
  expect(due).toBeGreaterThan(now)
  expect(due - now).toBeLessThanOrEqual(300)
  const urgent = { ...work, key: 'error', priority: 8 }
  expect(beginMascotExit(stage.current, urgent, due - 1, due - 1)).toBeNull()
  expect(nextDecisionAt(stage, due - 1, false, playMs)).toBe(due)
  expect(switchSettles(stage, urgent, due - 1)).toBe(false)
  expect(switchSettles(stage, poke, now)).toBe(true)
  expect(switchSettles(stage, urgent, due)).toBe(true)
  expect(nextDecisionAt(stage, due, false, playMs)).toBe(Infinity)
  expect(beginMascotExit({ ...idle, start: 0 }, poke, now, now)).toBeNull()
})

test('both sides restart at the puffed cheeks until the previous poke finishes', () => {
  const stage = freshStage(0)
  for (const key of ['poke-left', 'poke-right']) {
    const { durs, still } = CLAUDE_GIRL_SHEETS[key]
    const puff = durs.slice(0, still).reduce((sum, ms) => sum + ms, 0)
    expect(puff).toBeGreaterThan(0)
    stage.current = { ...idle, start: 0 }
    stage.reaction = { ...poke, fresh: true }
    expect(pokeSeekMs(stage, key, 1)).toBe(puff)
    stage.reaction.fresh = false
    stage.current = { ...poke, start: 0 }
    expect(pokeSeekMs(stage, key, playMs(poke.key) - 1)).toBe(puff)
    expect(pokeSeekMs(stage, key, playMs(poke.key))).toBe(0)
    expect(pokeSeekMs(stage, 'tickle', 1)).toBe(0)
    stage.current.done = true
    expect(pokeSeekMs(stage, key, 1)).toBe(0)
  }
})

test('finishing a lift only starts the loop while held; a release wins over late completions', () => {
  const stage = freshStage(0)
  stage.press = { id: 1, x: 0, y: 0, lifted: true }
  stage.reaction = { key: 'drag-lift', mode: 'once', fresh: false }
  finishStage(stage, 'drag-lift', 1, Math.random)
  expect(stage.reaction).toMatchObject({ key: 'drag', mode: 'loop' })
  stage.press = null
  stage.reaction = { key: 'drag-land', mode: 'once', fresh: false }
  finishStage(stage, 'drag-lift', 2, Math.random)
  expect(stage.reaction.key).toBe('drag-land')
  finishStage(stage, 'drag-land', 3, Math.random)
  expect(stage.reaction).toBeNull()
})

test('drag follows in whole pixels and stays lifted even far outside the hit area', () => {
  const lifted = mascotDragTarget(0, 0)
  const right = mascotDragTarget(1000, 1000)
  const left = mascotDragTarget(-1000, -1000)
  expect(left.x).toBeLessThan(lifted.x)
  expect(right.x).toBeGreaterThan(lifted.x)
  expect(left.y).toBeLessThan(lifted.y)
  expect(right.y).toBeGreaterThan(lifted.y)
  expect(right.y).toBeLessThan(0)
  expect(mascotDragTarget(10000, 10000)).toEqual(right)
  const middle = mascotDragTarget(13.5, -5.1)
  expect(Number.isInteger(middle.x) && Number.isInteger(middle.y)).toBe(true)
})
