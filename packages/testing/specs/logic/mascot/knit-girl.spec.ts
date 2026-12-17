/**
 * @capability mascot
 * @features mascot
 * @risk Knit Girl shows padding or a neighbour's pose, drops a prop on a state change, or jumps to the peak of a laugh on a repeated tap.
 */
import { expect, test } from 'vitest'
import { CLAUDE_GIRL_SHEETS, KNIT_GIRL_FRAME_MS, KNIT_GIRL_SHEETS, actionCycles, knitGirlExit } from '@dsh-claude-style/client/pure'

test('every Knit Girl action fits its own atlas and keeps its still and release in bounds', () => {
  expect(KNIT_GIRL_FRAME_MS).toBe(1000 / 24)
  expect(Object.keys(KNIT_GIRL_SHEETS).sort()).toEqual(Object.keys(CLAUDE_GIRL_SHEETS).sort())
  expect(KNIT_GIRL_SHEETS.idle.still).toBe(0)
  for (const [key, sheet] of Object.entries(KNIT_GIRL_SHEETS)) {
    const { frames, still, columns, loop } = sheet
    expect(sheet).not.toHaveProperty('durs')
    expect(sheet.box).toEqual([0, 0, 69, 66])
    expect(columns).toBe(Math.min(frames, 8))
    expect([frames, still, ...loop ?? []].every(Number.isInteger)).toBe(true)
    expect(still >= 0 && still < frames).toBe(true)
    expect(Boolean(loop)).toBe(Object.hasOwn(actionCycles, key))
    if (!loop) continue
    const [first, last] = loop
    expect(loop).toHaveLength(2)
    expect(first > 0 && first < last && last < frames - 1).toBe(true)
    expect(still >= first && still <= last).toBe(true)
  }
})

test('interruptions retrace an opening, lower from a held pose or bridge a swing, keeping every release drawing at 24 fps', () => {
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
      } else if (['music', 'conducting', 'drag', 'notification'].includes(key)) {
        const nearer = frame - first < last - frame ? first : last
        expect(path.slice(-tail.length - 1)).toEqual([nearer, ...tail])
        expect(path.slice(0, -tail.length).every(pose => pose >= first && pose <= last)).toBe(true)
        if (key === 'drag') {
          const landing = knitGirlExit(key, elapsed, repeat, 'drag-land')
          expect(landing.steps.map(step => step.frame)).toEqual(path.slice(0, -tail.length))
        }
      } else expect(path).toEqual([frame, ...tail])
    }
  }
})

test('a partial lift returns to rest and an interrupted landing keeps lowering', () => {
  const lift = knitGirlExit('drag-lift', 4.5 * KNIT_GIRL_FRAME_MS, false, 'idle')
  expect(lift.steps.map(step => step.frame)).toEqual([4, 3, 2, 1, 0])
  const landing = knitGirlExit('drag-land', 5.5 * KNIT_GIRL_FRAME_MS, false, 'poke-left')
  expect(landing.steps.at(-1)?.frame).toBe(KNIT_GIRL_SHEETS['drag-land'].frames - 1)
  expect(landing.steps.every(({ frame }, index, steps) => !index || frame > steps[index - 1].frame)).toBe(true)
})

test('the next tap carries the shared opening, rejoins it from a later smile, or finishes the return to idle', () => {
  for (const key of ['poke-left', 'poke-right']) {
    for (const next of ['poke-left', 'poke-right', 'tickle']) {
      for (let frame = 0; frame <= 5; frame++) {
        const at = (frame + 0.5) * KNIT_GIRL_FRAME_MS
        expect(knitGirlExit(key, at, false, next)).toEqual({ steps: [{ frame, at: 0 }], seekMs: at })
      }
      const bridge = knitGirlExit(key, 9.5 * KNIT_GIRL_FRAME_MS, false, next)
      expect(bridge.steps.map(step => step.frame)).toEqual([9, 8, 7, 6, 5])
      expect(bridge.seekMs).toBe(5 * KNIT_GIRL_FRAME_MS)
      const last = KNIT_GIRL_SHEETS[key].frames - 1
      const release = knitGirlExit(key, (last - 1.5) * KNIT_GIRL_FRAME_MS, false, next)
      expect(release.steps.at(-1)?.frame).toBe(last)
      expect(release.seekMs).toBe(0)
    }
  }
})
