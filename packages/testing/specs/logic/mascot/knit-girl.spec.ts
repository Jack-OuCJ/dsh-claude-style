/**
 * @capability mascot
 * @features mascot
 * @risk Knit Girl shows padding or a neighbour's pose, drops a prop on a state change, or jumps to the peak of a laugh on a repeated tap.
 */
import { expect, test } from 'vitest'
import { CLAUDE_GIRL_SHEETS, KNIT_GIRL_FRAME_MS, KNIT_GIRL_SHEETS, actionCycles, knitGirlExit, knitGirlSeekMs } from '@dsh-claude-style/client/pure'

test('every Knit Girl action fits its own atlas and keeps its still and release in bounds', () => {
  expect(KNIT_GIRL_FRAME_MS).toBe(1000 / 60)
  expect(Object.keys(KNIT_GIRL_SHEETS).sort()).toEqual(Object.keys(CLAUDE_GIRL_SHEETS).sort())
  expect(KNIT_GIRL_SHEETS.idle.still).toBe(0)
  for (const [key, sheet] of Object.entries(KNIT_GIRL_SHEETS)) {
    const { frames, still, columns, loop } = sheet
    expect(sheet).not.toHaveProperty('durs')
    expect(sheet.box).toEqual([0, 0, 69, 66])
    expect(columns).toBe(12)
    expect([frames, still, ...loop ?? []].every(Number.isInteger)).toBe(true)
    expect(still >= 0 && still < frames).toBe(true)
    expect(Boolean(loop)).toBe(key === 'sleeping' || Object.hasOwn(actionCycles, key))
    if (!loop) continue
    const [first, last] = loop
    expect(loop).toHaveLength(2)
    expect(first > 0 && first < last && last < frames - 1).toBe(true)
    expect(frames - 1 - last).toBe(first)
    expect(still >= first && still <= last).toBe(true)
  }
})

test('interruptions retrace an opening, lower from a held pose or bridge a swing, keeping every release drawing at 60 fps', () => {
  for (const [key, { frames, loop }] of Object.entries(KNIT_GIRL_SHEETS)) {
    if (!loop) continue
    const [first, last] = loop
    const tail = Array.from({ length: frames - last - 1 }, (_, index) => last + 1 + index)
    for (let frame = 0; frame <= last; frame++) {
      const repeat = frame >= first
      const elapsed = (frame + 0.5 + (repeat ? 2 * (last - first + 1) - first : 0)) * KNIT_GIRL_FRAME_MS
      const { steps } = knitGirlExit(key, elapsed, repeat)
      expect(steps[0]).toEqual({ frame, at: 0 })
      expect(steps.every(({ at }, index) => at === index * KNIT_GIRL_FRAME_MS)).toBe(true)
      const path = steps.map(step => step.frame)
      if (!repeat) {
        expect(path.at(-1)).toBe(0)
        expect(path.every((pose, index) => !index || pose < path[index - 1])).toBe(true)
      } else {
        const nearer = frame - first < last - frame ? first : last
        expect(path.slice(-tail.length - 1)).toEqual([nearer, ...tail])
        expect(path.slice(0, -tail.length).every(pose => pose >= first && pose <= last)).toBe(true)
        if (key === 'drag') {
          const landing = knitGirlExit(key, elapsed, repeat, 'drag-land')
          expect(landing.steps.map(step => step.frame)).toEqual(path.slice(0, -tail.length))
        }
      }
    }
  }
})

test('the lift hands off at its peak, the swing wraps on the second and an interrupted landing keeps lowering', () => {
  expect(KNIT_GIRL_SHEETS['drag-lift'].still).toBe(23)
  expect(KNIT_GIRL_SHEETS.drag.loop).toEqual([30, 89])
  expect(knitGirlExit('drag', 500, false).steps[0].frame).toBe(30)
  expect(knitGirlExit('drag', 999.999, true).steps[0].frame).toBe(89)
  expect(knitGirlExit('drag', 1000, true).steps[0].frame).toBe(30)
  const lift = knitGirlExit('drag-lift', 4.5 * KNIT_GIRL_FRAME_MS, false, 'idle')
  expect(lift.steps.map(step => step.frame)).toEqual([4, 3, 2, 1, 0])
  const landing = knitGirlExit('drag-land', knitGirlSeekMs('drag-land'), false, 'poke-left')
  expect(landing.steps[0].frame).toBe(13)
  expect(landing.steps.at(-1)?.frame).toBe(KNIT_GIRL_SHEETS['drag-land'].frames - 1)
  expect(landing.steps.every(({ frame }, index, steps) => !index || frame > steps[index - 1].frame)).toBe(true)
})

test('the next tap carries the shared opening, rejoins it from a later smile, or finishes the return to idle', () => {
  const gestures = ['poke-left', 'poke-right', 'tickle']
  for (const key of gestures) {
    for (const next of gestures) {
      for (let frame = 0; frame <= 13; frame++) {
        const at = (frame + 0.5) * KNIT_GIRL_FRAME_MS
        expect(knitGirlExit(key, at, false, next)).toEqual({ steps: [{ frame, at: 0 }], seekMs: at })
      }
      const bridge = knitGirlExit(key, 17.5 * KNIT_GIRL_FRAME_MS, false, next)
      expect(bridge.steps.map(step => step.frame)).toEqual([17, 16, 15, 14, 13])
      expect(bridge.seekMs).toBe(13 * KNIT_GIRL_FRAME_MS)
      expect(knitGirlExit(next, knitGirlSeekMs(next, bridge.seekMs), false).steps[0].frame).toBe(13)
      const last = KNIT_GIRL_SHEETS[key].frames - 1
      const release = knitGirlExit(key, (last - 1.5) * KNIT_GIRL_FRAME_MS, false, next)
      expect(release.steps.at(-1)?.frame).toBe(last)
      expect(release.seekMs).toBe(0)
    }
  }
})

test('switches join the sleeping, lifted and resting drawings instead of replaying the previous gesture', () => {
  const exit = (key: string, frame: number, next: string, loop = false) => {
    const { steps, seekMs } = knitGirlExit(key, (frame + 0.5) * KNIT_GIRL_FRAME_MS, loop, next)
    return [steps.at(-1)?.frame, Math.round(seekMs / KNIT_GIRL_FRAME_MS)]
  }
  expect(exit('sleeping', 12, 'waking')).toEqual([12, 12])
  expect(exit('sleeping', 65, 'waking', true)).toEqual([149, 30])
  expect(exit('sleeping', 65, 'typing', true)).toEqual([179, 0])
  expect(exit('idle-yawn', 165, 'sleeping')).toEqual([179, 30])
  expect(exit('idle-yawn', 116, 'thinking')).toEqual([123, 0])
  expect(exit('idle-yawn', 185, 'happy')).toEqual([209, 0])
  expect(exit('drag-lift', 23, 'drag')).toEqual([23, 30])
  expect(exit('drag', 44, 'drag-land', true)).toEqual([89, 13])
  expect(exit('idle', 95, 'idle-tea', true)).toEqual([139, 0])
})

test('all 650 distinct action pairs can interrupt at every visible frame without exceeding the release stride', () => {
  const keys = Object.keys(KNIT_GIRL_SHEETS)
  let pairs = 0
  for (const key of keys) {
    const { frames, loop } = KNIT_GIRL_SHEETS[key]
    for (const next of keys) {
      if (key === next) continue
      pairs++
      for (let frame = 0; frame <= (loop?.[1] ?? frames - 1); frame++) {
        const repeat = Boolean(loop && frame >= loop[0])
        const time = (frame + 0.5 - (repeat ? loop![0] : 0)) * KNIT_GIRL_FRAME_MS
        const { steps, seekMs } = knitGirlExit(key, time, repeat, next)
        const exit = steps[steps.length - 1].frame
        const entry = Math.floor(seekMs / KNIT_GIRL_FRAME_MS + 0.00001)
        const rest = entry === 0 && (exit === 0 || exit === frames - 1 || (key === 'idle-yawn' && exit === 123))
        const sleep = (next === 'sleeping' || next === 'waking') && (
          (entry === 30 && (key === 'idle-yawn' && exit === 179 || key === 'sleeping' && exit === 149 || key === 'waking' && exit === 30))
          || key === 'sleeping' && exit <= 30 && exit === entry)
        const held = (key === 'drag-lift' && exit === 23 || key === 'drag' && (exit === 30 || exit === 89))
          && (next === 'drag' && entry === 30 || next === 'drag-land' && entry === 13)
        const poke = ['poke-left', 'poke-right', 'tickle']
        const tap = poke.includes(key) && poke.includes(next) && entry === exit && entry <= 13
        const stride = key === 'idle' ? 6 : key === 'thinking' || key === 'sleeping' ? 5 : 3
        if (!(rest || sleep || held || tap) || steps[0].frame !== frame || steps.some(({ frame: pose }, j) =>
          pose < 0 || pose >= frames || (j > 0 && Math.abs(pose - steps[j - 1].frame) > stride
            && !(loop && steps[j - 1].frame === loop[0] && pose === loop[1] + 1)))) {
          throw new Error(`${key}:${frame} → ${next}, exit ${exit}, entry ${entry}`)
        }
      }
    }
  }
  expect(pairs).toBe(650)
})
