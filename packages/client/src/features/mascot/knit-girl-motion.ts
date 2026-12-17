import { motionMs } from '../../shared/motion'
import { KNIT_GIRL_FRAME_MS, KNIT_GIRL_SHEETS } from './sheets'

// D9: bound the trip to a junction, leaving the authored lowering frames intact.
const APPROACH_FRAMES = Math.floor(2 * motionMs('--dsh-claude-duration-swap') / KNIT_GIRL_FRAME_MS)
const SHARED_POSE = 5
// Only these loops swing far enough from the release pose to need a bridge.
const SWINGING = new Set(['music', 'conducting', 'drag', 'notification'])

export function knitPoke(key: string) {
  return key === 'poke-left' || key === 'poke-right' || key === 'tickle'
}

/** Both players read the active WAAPI phase. Only the composer joins successive taps mid-gesture. */
export function knitGirlExit(key: string, elapsed: number, repeating: boolean, next?: string) {
  const { frames, loop } = KNIT_GIRL_SHEETS[key]
  const last = frames - 1
  const [start, end] = loop ?? [0, last]
  const position = Math.floor(elapsed / KNIT_GIRL_FRAME_MS)
  const frame = repeating ? start + position % (end - start + 1) : Math.min(position, loop ? start : last)
  const path = [frame]
  let seekMs = 0

  function approach(target: number) {
    const count = Math.min(Math.abs(target - frame), APPROACH_FRAMES)
    for (let i = 1; i <= count; i++) path.push(frame + Math.round((target - frame) * i / count))
  }

  if (loop) {
    if (frame < start) approach(0)
    else {
      // Both ends show the same pose. Held gestures can lower directly,
      // without replaying a blink or a fingertip movement backwards.
      if (SWINGING.has(key)) approach(frame - start < end - frame ? start : end)
      if (key !== 'drag' || next !== 'drag-land') {
        for (let i = end + 1; i <= last; i++) path.push(i)
      }
    }
  } else if (next && knitPoke(key) && knitPoke(next) && frame - SHARED_POSE < last - frame) {
    // The smile, covered smile and laugh share frames 0…5. During that
    // lead-in carry even a partial frame across a sheet change.
    if (frame > SHARED_POSE) approach(SHARED_POSE)
    seekMs = frame <= SHARED_POSE ? elapsed : SHARED_POSE * KNIT_GIRL_FRAME_MS
  } else if (key !== 'idle' && key !== 'sleeping') {
    // The composer joins the landing at the top of the lift. An interrupted
    // landing must keep lowering even when it is near the start of the strip.
    const lower = key === 'waking' || (key === 'drag-land' && next !== undefined)
    approach(key === 'idle-yawn' ? 0 : lower || last - frame < frame ? last : 0)
  }
  return { steps: path.map((frame, index) => ({ frame, at: index * KNIT_GIRL_FRAME_MS })), seekMs }
}
