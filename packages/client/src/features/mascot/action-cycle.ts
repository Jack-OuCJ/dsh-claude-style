import { CLAUDE_GIRL_SHEETS } from './sheets'
import type { ClaudeGirlAction } from './sheets'

// Inclusive ranges: only the middle repeats. The entry and the lowering
// poses on either side are shared by the composer and the action preview.
export const actionCycles: Partial<Record<ClaudeGirlAction, [number, number]>> = {
  thinking: [5, 11],
  happy: [4, 12],
  error: [4, 11],
  music: [4, 11],
  conducting: [4, 13],
  drag: [4, 10],
  typing: [4, 19],
  building: [4, 17],
  compacting: [4, 21],
  notification: [4, 17],
}

type Pose = { frame: number, at: number }
type Translate = (frame: number) => string

function poses(key: string, first: number, last: number, end: number) {
  const { durs } = CLAUDE_GIRL_SHEETS[key]
  const frames: Pose[] = []
  let at = 0
  for (let frame = first; frame <= last; frame++) {
    frames.push({ frame, at })
    at += durs[frame]
  }
  frames.push({ frame: end, at })
  return frames
}

export function poseKeyframes(steps: Pose[], translate: Translate) {
  const duration = steps[steps.length - 1].at
  return steps.map(({ frame, at }) => ({ offset: at / duration, transform: translate(frame), easing: 'steps(1)' }))
}

/** Keep the same handle across the handoff so preview pause and player teardown own both phases. */
export function playActionCycle(strip: HTMLElement, key: string, translate: Translate) {
  const range = actionCycles[key as ClaudeGirlAction]
  if (!range) return null
  const [first, last] = range
  const intro = poses(key, 0, first - 1, first)
  const animation = strip.animate(poseKeyframes(intro, translate), { duration: intro[first].at, fill: 'both' })
  animation.finished.then(() => {
    if (animation.playState === 'idle') return
    const loop = poses(key, first, last, first)
    const effect = animation.effect as KeyframeEffect
    effect.setKeyframes(poseKeyframes(loop, translate))
    effect.updateTiming({ duration: loop[loop.length - 1].at, iterations: Infinity })
    animation.currentTime = 0
    if (animation.playState !== 'paused') animation.play()
  }, () => {
    // Switching or unmounting during the entry cancels its finished promise.
  })
  return animation
}

export function isGestureStrip(key: string) {
  return key.startsWith('poke-') || key.startsWith('drag-') || key === 'tickle'
}

// Some loops move a prop from hand to hand or lift both arms above the
// shoulders. Pick a release arc from that pose, avoiding a cross-body jump.
function releasePoses(key: string, frame: number, last: number) {
  if (key.startsWith('poke-') && frame <= 8) return [3, 2, 1, 0]
  if (key === 'tickle' && frame <= 13) return frame <= 5 ? [3, 2, 1, 0] : [12, 3, 1, 0].filter(index => index !== frame)
  if (key === 'building' && frame <= 6) return [3, 2, 1, 0]
  if (key === 'compacting' && frame >= 10 && frame <= 19) {
    if (frame === 10 || frame === 19) return [24, 25]
    if (frame === 11 || frame === 18) return [19, 24, 25]
    return [18, 19, 24, 25]
  }
  if (key === 'typing' && frame >= 13 && frame <= 17) {
    if (frame === 13 || frame === 17) return [22, 23]
    if (frame === 14 || frame === 16) return [17, 22, 23]
    return [16, 17, 22, 23]
  }
  if (key === 'happy' && frame >= 5 && frame <= 10) {
    if (frame <= 8) return [5, 4, 2, 0].filter(index => index !== frame)
    return [11, 12, 14, 15]
  }
  if (key === 'conducting' && frame <= 12) {
    if (frame <= 5) return [3, 2, 1, 0]
    if (frame <= 8) return [9, 13, 15, 17]
    return [13, 14, 16, 17]
  }
  if (key === 'drag' && frame >= 5 && frame <= 8) return [frame < 7 ? 4 : 9, 12, 14, 15]
  if (key === 'music' && frame >= 5 && frame <= 9) return [10, 12, 13, 14]
  if (key === 'error' && frame > 4) return [12, 13, 15, 16]
  return [last - 3, last - 2, last - 1, last].filter(index => index > frame)
}

/** Locate the drawing using the same frame durations that drive the active WAAPI range. */
export function actionExit(key: string, elapsed: number, repeating: boolean) {
  const sheet = CLAUDE_GIRL_SHEETS[key]
  const range = actionCycles[key as ClaudeGirlAction]
  const last = sheet.frames - 1
  // Reaction previews omit the final (identical) copy of their first pose.
  const gesture = isGestureStrip(key)
  const [start, end] = range ?? [0, gesture ? last - 1 : last]
  const first = repeating ? start : 0
  const limit = repeating ? end : start
  const period = sheet.durs.slice(first, limit + 1).reduce((sum, ms) => sum + ms, 0)
  let phase = repeating ? elapsed % period : elapsed
  let frame = first
  while (frame < limit && phase >= sheet.durs[frame]) phase -= sheet.durs[frame++]

  // An interrupted entrance retraces only the few poses already shown.
  // Once in the loop, use the dedicated release instead of speeding through
  // the rest of the cycle. Four beats fit inside the 300 ms switch budget.
  const path = [frame]
  if ((range && frame < start) || (gesture && frame < 4)) {
    for (let i = frame - 1; i >= 0; i--) path.push(i)
  } else if (range || gesture) {
    path.push(...releasePoses(key, frame, last))
  } else if (key === 'idle') {
    if (frame !== 0 && frame < last) {
      if (frame >= 7 && frame <= 9) path.push(10)
      if (frame >= 2 && frame <= 10) path.push(11)
      path.push(last)
    }
  } else if (frame !== 0) path.push(0)
  const beats = [0, 68, 140, 214, 294]
  return path.map((index, step) => ({ frame: index, at: beats[step] }))
}
