import { requestFrame } from '@dsh-claude-style/engine/frame'
import { motionEaseAt, motionMs, motionValue } from '../../shared/motion'
import { MIN_SHOW_MS, REACTION_PRIORITY } from './mascot-stage'
import type { MascotPick, MascotStage } from './mascot-stage'
import { CLAUDE_GIRL_SHEETS } from './sheets'

// D9: the two halves of a swap share one budget, including the old state's
// minimum hold. Leave the resting pose visible before replacing the sheet.
const SWAP_MS = 2 * motionMs('--dsh-claude-duration-swap')
const REST_MS = motionMs('--dsh-claude-duration-swap-gap')
const BOOKENDS = new Set(['idle', 'thinking', 'happy', 'error', 'music', 'conducting'])

/** The first request owns the deadline; later requests only change the destination. */
export function beginMascotExit(current: NonNullable<MascotStage['current']>, next: MascotPick, now: number, elapsed: number) {
  if (current.exitAt !== undefined || current.mode !== 'loop' || current.priority === REACTION_PRIORITY || next.priority === REACTION_PRIORITY) return null
  const { durs } = CLAUDE_GIRL_SHEETS[current.key]
  const phase = elapsed % durs.reduce((sum, ms) => sum + ms, 0)
  // The bookended sheets close on idle's opening pose. Other loops return
  // to their own first frame; `still` is the reduced-motion illustration.
  const rest = BOOKENDS.has(current.key) ? durs.length - 1 : durs.length
  const frames: { frame: number, at: number }[] = []
  let at = -phase
  if (phase >= durs[0]) {
    for (let frame = 0; frame < rest; frame++) {
      if (at + durs[frame] > 0) frames.push({ frame, at: Math.max(0, at) })
      at += durs[frame]
    }
  }
  const travel = Math.min(Math.max(0, at), SWAP_MS - REST_MS)
  if (at > travel) {
    // Shorten the long holds and accelerate towards rest. Even the shortest
    // drawings get a share of the time independent of their original length.
    frames.forEach((entry, index) => {
      entry.at = travel * (index / frames.length + motionEaseAt('--dsh-claude-ease-out', entry.at / at)) / 2
    })
  }
  frames.push({ frame: phase < durs[0] ? 0 : rest % durs.length, at: travel })
  const hold = next.priority <= current.priority ? current.start + MIN_SHOW_MS - now : 0
  current.exitAt = now + Math.min(SWAP_MS, Math.max(hold, travel > 0 ? travel + REST_MS : 0))
  return frames
}

/** Both sides puff their cheeks at the strip's still pose. Seek the animation and its backstop together. */
export function pokeSeekMs({ current, reaction }: Pick<MascotStage, 'current' | 'reaction'>, key: string, now: number) {
  if (!key.startsWith('poke-')) return 0
  // A second click can arrive while the first sheet is still decoding.
  if (reaction?.fresh) {
    if (!reaction.key.startsWith('poke-')) return 0
  } else {
    if (!current?.key.startsWith('poke-') || current.done) return 0
    const previous = CLAUDE_GIRL_SHEETS[current.key]
    if (now - current.start >= previous.durs.reduce((sum, ms) => sum + ms, 0)) return 0
  }
  const { durs, still } = CLAUDE_GIRL_SHEETS[key]
  return durs.slice(0, still).reduce((sum, ms) => sum + ms, 0)
}

const LIFT = Number.parseFloat(motionValue('--dsh-claude-distance-travel'))
const REACH = Number.parseFloat(motionValue('--dsh-claude-distance-rise'))
const BOB = Number.parseFloat(motionValue('--dsh-claude-distance-nudge'))

export function mascotDragTarget(dx: number, dy: number) {
  return { x: Math.round(REACH * Math.tanh(dx / (3 * REACH))), y: Math.round(BOB * Math.tanh(dy / (3 * BOB)) - LIFT) }
}

/** D40: only the short spring needs frame writes. The sheet and the hit area travel together. */
export function createMascotDrag(root: HTMLElement) {
  const origin = { x: 0, y: 0 }
  let from = origin
  let target = origin
  let start = 0
  let duration = 0
  let cancel: (() => void) | null = null

  function positionAt(now: number) {
    if (now >= start + duration) return target
    const eased = motionEaseAt('--dsh-claude-ease-spring', (now - start) / duration)
    return { x: from.x + (target.x - from.x) * eased, y: from.y + (target.y - from.y) * eased }
  }

  function write(now: number) {
    const position = positionAt(now)
    // Keep even the spring's overshoot within reach. Release can bounce past zero.
    const x = Math.round(Math.max(-REACH, Math.min(REACH, position.x)))
    const y = Math.round(Math.max(-LIFT - BOB, position.y))
    root.style.transform = x || y ? `translate(${x}px, ${y}px)` : ''
    cancel = now < start + duration ? requestFrame({ write }) : null
  }

  function move(to = origin) {
    if (target.x === to.x && target.y === to.y) return
    const now = performance.now()
    // Pointer moves can outpace paint: retain the unrounded progress between them.
    from = positionAt(now)
    target = to
    start = now
    duration = motionMs(to === origin ? '--dsh-claude-duration-move' : '--dsh-claude-duration-feedback')
    if (cancel === null) cancel = requestFrame({ write })
  }

  function reset() {
    if (cancel === null && target === origin) return
    cancel?.()
    cancel = null
    from = target = origin
    root.style.transform = ''
  }

  return { move, reset }
}
