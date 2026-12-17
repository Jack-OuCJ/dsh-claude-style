import { motionMs } from '../../shared/motion'
import { KNIT_GIRL_FPS, KNIT_GIRL_FRAME_MS, KNIT_GIRL_SHEETS } from './sheets'

// Dividing by a rounded frame duration can put an exact second one frame behind.
const frameAt = (ms: number) => Math.floor(ms * KNIT_GIRL_FPS / 1000)
const APPROACH_FRAMES = frameAt(2 * motionMs('--dsh-claude-duration-swap'))
const POKE_SHARED_END = 13
const LANDING_START = 13
const YAWN_REST = 123
const SLEEP_START = KNIT_GIRL_SHEETS.sleeping.still
const YAWN_SLEEP = KNIT_GIRL_SHEETS['idle-yawn'].frames - 1 - SLEEP_START

export function knitPoke(key: string) {
  return key === 'poke-left' || key === 'poke-right' || key === 'tickle'
}

/** The composer stops on the shared pose; the gallery can play the complete strip. */
export function knitGirlFrames(key: string) {
  if (key === 'drag-lift') return KNIT_GIRL_SHEETS[key].still + 1
  if (key === 'idle-yawn') return YAWN_SLEEP + 1
  return KNIT_GIRL_SHEETS[key].frames
}

/** WAAPI can truncate fractional microseconds into the preceding drawing. */
export function knitGirlSeekMs(key: string, carriedMs = 0) {
  const seek = key === 'drag-land' ? LANDING_START * KNIT_GIRL_FRAME_MS : carriedMs
  return Math.ceil(seek * 1000) / 1000
}

/** Start at a visible drawing, including when a second selection interrupts the release itself. */
export function knitGirlTransition(key: string, frame: number, next?: string) {
  const { frames, loop } = KNIT_GIRL_SHEETS[key]
  const last = frames - 1
  const path = [frame]
  let entry = 0

  // D9: spend the swap budget on quiet poses. Cap the stride through moving
  // hands, a raised cup or a turning head even when the source strip is long.
  function approach(target: number, stride = 2, budget = APPROACH_FRAMES) {
    const distance = Math.abs(target - frame)
    const count = Math.min(distance, Math.max(budget, Math.ceil(distance / stride)))
    for (let i = 1; i <= count; i++) path.push(frame + Math.round((target - frame) * i / count))
  }

  if (loop) {
    const [start, end] = loop
    if (frame < start && key === 'sleeping' && next === 'waking') entry = frame
    else if (frame < start) approach(0, key === 'sleeping' || key === 'drag' ? 1 : 2)
    else if (frame > end) approach(last, 1)
    else {
      // Both ends of every loop match. Leave through the nearer one so a
      // partly closed eye or a raised stamp cannot snap to its resting height.
      const stride = key === 'sleeping' || key === 'thinking' ? 5 : key === 'drag' ? 1 : 3
      approach(frame - start < end - frame ? start : end, stride, Math.ceil(APPROACH_FRAMES / 2))
      if (key === 'drag' && next === 'drag-land') entry = LANDING_START
      else if (key === 'sleeping' && next === 'waking') entry = SLEEP_START
      else for (let i = end + 1; i <= last; i++) path.push(i)
    }
  } else if (key === 'idle') {
    // Finish a blink already in progress. Leave a quiet breath without crossing the blink.
    approach(frame < 89 ? 0 : last, frame >= 85 && frame < 109 ? 3 : 6, Math.ceil(APPROACH_FRAMES / 2))
  } else if (key === 'idle-yawn') {
    if ((next === 'sleeping' || next === 'waking') && frame >= YAWN_REST) {
      approach(YAWN_SLEEP, frame > YAWN_SLEEP ? 1 : 2)
      entry = SLEEP_START
    } else if (frame > YAWN_SLEEP) approach(last, 1)
    else approach(frame < YAWN_REST / 2 ? 0 : YAWN_REST)
  } else if (key === 'waking') {
    if (frame <= SLEEP_START && next === 'sleeping') {
      approach(SLEEP_START, 1)
      entry = SLEEP_START
    } else approach(frame <= SLEEP_START + 12 ? 0 : last, frame <= SLEEP_START + 12 ? 1 : 2)
  } else if (key === 'drag-lift' && (next === 'drag' || next === 'drag-land') && frame <= KNIT_GIRL_SHEETS[key].still) {
    approach(KNIT_GIRL_SHEETS[key].still, 1)
    entry = next === 'drag' ? KNIT_GIRL_SHEETS.drag.loop![0] : LANDING_START
  } else if (next && knitPoke(key) && knitPoke(next) && frame - POKE_SHARED_END < last - frame) {
    entry = Math.min(frame, POKE_SHARED_END)
    approach(entry, key === 'tickle' ? 1 : 2)
  } else {
    const lower = key === 'drag-land' && frame >= LANDING_START
    const target = lower || last - frame < frame ? last : 0
    const stride = key === 'drag-land' || key === 'drag-lift' || key === 'tickle' ? 1
      : key === 'idle-butterfly' || key === 'idle-macaron' ? 3 : 2
    approach(target, stride)
  }
  return { steps: path.map((frame, index) => ({ frame, at: index * KNIT_GIRL_FRAME_MS })), seekMs: entry * KNIT_GIRL_FRAME_MS }
}

export function knitGirlExit(key: string, elapsed: number, repeating: boolean, next?: string) {
  const { frames, loop } = KNIT_GIRL_SHEETS[key]
  const [start, end] = loop ?? [0, frames - 1]
  const position = frameAt(elapsed)
  const frame = repeating ? start + position % (end - start + 1) : Math.min(position, loop ? start : end)
  const result = knitGirlTransition(key, frame, next)
  if (next && knitPoke(key) && knitPoke(next) && frame <= POKE_SHARED_END) {
    result.seekMs = elapsed % (frames * KNIT_GIRL_FRAME_MS)
  }
  return result
}
