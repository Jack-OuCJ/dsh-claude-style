import { COMPOSER_STACK, conversationSessionId, findComposerCard, findComposerSeat, findConversationSession, findHeroRoot } from '@dsh-claude-style/engine/host'
import { motionReduced } from '../../core/prefs'
import { pageHidden, subscribePageHidden } from '../../core/page-visibility'
import { MASCOT_KNITGIRL, MASCOT_STANDING_ATTR } from '../../constants'
import { playActionCycle, poseKeyframes } from './action-cycle'
import { beginMascotExit, createMascotDrag, mascotDragTarget, pokeSeekMs } from './claude-girl-motion'
import { knitGirlExit, knitGirlFrames, knitGirlSeekMs, knitGirlTransition, knitPoke } from './knit-girl-motion'
import { createMascotBubble } from './mascot-bubble'
import { createMascotSignals } from './mascot-signals'
import type { MascotMoment } from './mascot-signals'
import { decideStage, finishStage, freshStage, nextDecisionAt, switchSettles, takeMoment } from './mascot-stage'
import type { MascotPick, PlayMode } from './mascot-stage'
import { buildElement, createStamp, setAttributeIfChanged } from '@dsh-claude-style/engine/dom'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { FeatureUi } from '../../core/feature'
import type manifest from './mascot.manifest'
import type { makeMotion } from './pack-motion'

/** One animation's sheet: its frame count, its crop box `[x, y, width, height]` in logical pixels, and its still frame. */
export interface MascotSheet {
  frozen?: boolean
  advance?: boolean
  order?: number[]
  frames: number
  box: number[]
  still: number
  /** Each frame's own duration in milliseconds; absent means `frames` equal `frameMs` frames. */
  durs?: number[]
  /** Frames per sheet row (eight when absent); a strip that holds one long row says so here. */
  columns?: number
  /** The inclusive range to repeat after playing the opening once. */
  loop?: number[]
}

/** A character's sheet pipeline: whether a sheet plays, whether it never will, how it is painted. */
export interface MascotSheets {
  ready(key: string): boolean
  failed(key: string): boolean
  forgetFailure?(key: string): void
  paint(style: CSSStyleDeclaration, key: string, strip: HTMLElement): void
  dispose(): void
}

/**
 * The characters the player plays. A union of literals: the anchor mark is
 * built from the name, and the build reads the marks the stylesheets key on
 * off this type (scripts/build/source-tree.mjs).
 */
export type MascotName = 'crab' | 'deepy' | 'whalegirl' | 'claudegirl' | 'knitgirl' | 'pack'
export type BuiltinMascotName = Exclude<MascotName, 'pack'>

export interface MascotCharacter {
  custom?: {
    motion: ReturnType<typeof makeMotion>
    ready(index: number): boolean
    failed(index: number): boolean
    display(index: number, root: HTMLElement, sound: boolean, audioClip: string): void
    size: number
    id: string
    silence(): void
  }
  name: MascotName
  sheets: Record<string, MascotSheet>
  frameMs: number
  gutter?: number
  extras: string[]
  /** Uses the shared pose ranges, bounded exits and lift/landing strips in action-cycle.ts. */
  poseCycles?: boolean
  /** A once animation played on the way to sleep (mascot-stage.ts StageSurroundings.doze). */
  doze?: string
  createSheets(onReady: () => void, onFailure?: () => void): MascotSheets
}

/**
 * One mascot on the composer, played from its sheets
 * by the state the agent is in (packages/client/src/features/mascot/mascot-signals.ts).
 *
 * It stands on the composer card, or on the approval panel that takes the
 * card's place: that panel is the composer chain's fallback wrapper, whose
 * class-name fragment is the placement contract. The chat target is
 * subscribed while a session is followed, because an unsubscribed read
 * answers nothing in the trajectory view; one-off moments come from the
 * session's event stream. Priority and the clock rules are mascot-stage.ts's.
 *
 * Frames are a WAAPI `steps()` translation of the sheet strip, so playing
 * needs no timer and no DOM mutation and never wakes a pass; the old sheet
 * stays visible until the new one is ready, so a switch never blinks. A host
 * placement slot or activity service retires the host reads here.
 *
 * @param ui - shared handle table (`ui.composer`).
 * @param character - `{ name, sheets, frameMs, gutter, extras, doze, createSheets }`:
 *     `name` prefixes its class names and its anchor mark
 *     (`dsh-claude-<name>`, `data-dsh-claude-<name>-anchor`); `sheets` is the
 *     animation table (`{ frames, box, still, durs?, columns? }` per key, every
 *     key the signals, moments, sleep, extras and reactions name); `gutter` the
 *     transparent margin each frame cell carries in the character's sheets, in
 *     logical pixels (absent when they carry none); `extras` the idle extras;
 *     `doze` the once animation before sleep, when it draws one;
 *     `createSheets(onReady)` returns `{ ready, failed, paint, dispose }`.
 * @returns `{ sync, release, onActivity, dispose }`.
 */
export function createMascotPlayer(ctx: HostContext, ui: FeatureUi<typeof manifest>, character: MascotCharacter) {
  const knit = character.name === MASCOT_KNITGIRL
  const TICKLE_GAP_MS = 450
  const TICKLE_CLICKS = knit ? 3 : 4
  /** How far a press travels before it lifts the mascot. */
  const LIFT_PX = 4
  const PREFIX = `dsh-claude-${character.name}` as const
  /** The transparent margin each frame cell carries in this character's sheets (DEEPY_GUTTER), in logical pixels. */
  const GUTTER = character.gutter ?? 0
  /** A marker on the host element the mascot stands on, which makes it the mascot's containing block. */
  const ANCHOR_ATTR = `data-${PREFIX}-anchor` as const
  const anchorStamp = createStamp(ANCHOR_ATTR)
  /** The composer stack carrying the standing mark, kept so the mark leaves with the mascot. */
  let standingStack: HTMLElement | null = null
  const SHEETS = character.sheets
  const FRAME_MS = character.frameMs
  const poseCycles = character.poseCycles === true
  const enhanced = () => poseCycles && !motionReduced()
  let drag: ReturnType<typeof createMascotDrag> | null = null
  let requested: string | null = null
  const custom = character.custom

  let root: HTMLElement | null = null
  let sprite: HTMLElement | null = null
  let strip: HTMLElement | null = null
  /** The signal reader, created when the mascot first stands somewhere. */
  let signals: ReturnType<typeof createMascotSignals> | null = null

  /**
   * Everything the mascot is doing on the page it stands on: the session it
   * follows, the moment on screen and the one waiting its turn, the
   * reaction, the idle extra, the sleep and wake flags, the quiet spell,
   * the animation playing and the reader's own press or click run
   * (mascot-stage.ts decides on it).
   */
  let stage = freshStage(Date.now())
  let knitRelease: { next: string, steps: { frame: number, at: number }[], seekMs: number } | undefined

  // In the composer the lift hands off at its apex. Previews play each
  // complete strip, and the crop always uses the full atlas dimensions.
  const playFrames = (key: string) => knit ? knitGirlFrames(key) : SHEETS[key].frames

  /** How long one round of an animation lasts: its own per-frame durations, or its frame count at the character's pace. */
  const playMs = (key: string) => {
    const sheet = SHEETS[key]
    return sheet.durs === undefined ? playFrames(key) * FRAME_MS : sheet.durs.reduce((sum, ms) => sum + ms, 0)
  }

  // Built-in extras wait for the resting frame. Packs select and populate their sheets only after decoding.
  const idleRound = custom ? undefined : { ms: playMs('idle'), restMs: SHEETS.idle.durs?.[0] ?? FRAME_MS }

  /** What the stage's decisions read off the page: an idle extra starts only in motion, on a visible page. */
  const surroundings = () => ({
    extras: character.extras,
    extrasAllowed: !motionReduced() && !document.hidden,
    random: Math.random,
    doze: character.doze,
    // A bounded exit already carries idle to rest, including before a yawn.
    idleRound: enhanced() ? undefined : idleRound,
  })

  const sheets = character.createSheets(onSheetReady, poseCycles ? onSheetReady : undefined)
  const bubble = createMascotBubble(ctx, ui)
  // Pause the sprite's WAAPI loop and decision timer while the tab is hidden;
  // resume and catch up immediately when visibility returns.
  const stopVisibility = subscribePageHidden((hidden) => {
    if (root === null) return
    if (hidden) {
      if (stage.timer !== null) {
        clearTimeout(stage.timer)
        stage.timer = null
      }
      if (stage.animation !== null) stage.animation.pause()
      custom?.silence()
      return
    }
    if (stage.animation !== null && !still()) stage.animation.play()
    step()
  })

  function onSheetReady() {
    if (root !== null) step()
  }

  /** @returns the new root; the sprite and the strip are set beside it. */
  function build() {
    const built = buildElement('span', PREFIX)
    if (custom) {
      built.style.setProperty('--dsh-claude-pack-scale', String(custom.size / 100))
      built.setAttribute('data-pack', custom.id)
    }
    built.setAttribute('aria-hidden', 'true')
    sprite = buildElement('span', `${PREFIX}-sprite`)
    strip = buildElement('span', `${PREFIX}-strip`)
    sprite.appendChild(strip)
    if (custom) {
      const crop = buildElement('span', 'dsh-claude-pack-crop')
      crop.appendChild(sprite)
      built.appendChild(crop)
    } else built.appendChild(sprite)
    const hit = buildElement('span', `${PREFIX}-hit`)
    hit.addEventListener('pointerdown', onPressStart)
    hit.addEventListener('pointermove', onPressMove)
    hit.addEventListener('pointerup', onPressEnd)
    hit.addEventListener('pointercancel', onPressCancel)
    if (poseCycles) {
      drag = createMascotDrag(built)
      hit.addEventListener('lostpointercapture', onPressCancel)
    }
    // The card a mascot stands on can be a button of its own (the home
    // page's "choose a workspace" card): a click on the mascot stays here.
    hit.addEventListener('click', event => { event.stopPropagation() })
    hit.addEventListener('pointerenter', bubble.enter)
    hit.addEventListener('pointerleave', bubble.leave)
    hit.appendChild(bubble.element)
    built.appendChild(hit)
    return built
  }

  /**
   * Where the mascot stands on the page shown: the home page's card, or
   * the main conversation's input area (its composer stack, or the panel
   * that takes the card's place) when the conversation is in scope. Null
   * when neither is on screen.
   */
  function findStand(conversation: boolean): { element: Element, session: string | null, place: string } | null {
    // The composer pass answers with the card it read; with that feature off
    // the page (its scope preference) the hero root and the page's first card
    // are the same answer.
    const heroCard = ui.composer
      ? ui.composer.heroCard()
      : findHeroRoot() === null ? null : findComposerCard()
    if (heroCard !== null) return { element: heroCard, session: null, place: 'card' }
    if (!conversation) return null
    if (ui.composer !== undefined && ui.composer.isChatHidden()) return null
    const content = findConversationSession()
    const seat = content === null ? null : findComposerSeat(content)
    if (seat === null) return null
    const session = conversationSessionId(content)
    // The composer chain's own wrapper (ui-renderer): the host hides it
    // inline when a panel is elected, and mounts that panel right after it.
    const fallback = seat.querySelector<HTMLElement>('[data-chain-overlay-fallback="conversation.composer"]')
    if (fallback !== null && fallback.style.display === 'none') {
      const panel = fallback.nextElementSibling
      return panel === null ? null : { element: panel, session, place: 'panel' }
    }
    const stack = seat.querySelector(COMPOSER_STACK)
    return stack === null ? null : { element: stack, session, place: 'stack' }
  }

  /**
   * Each pass: stand where the page puts the mascot, follow that page's
   * session, read its state.
   * @param conversation - whether the conversation page is in scope.
   */
  function sync(conversation: boolean) {
    const stand = findStand(conversation)
    if (stand === null) {
      release()
      return
    }
    if (root === null) root = build()
    if (signals === null) {
      stage.quietSince = Date.now()
      signals = createMascotSignals(ctx, onMoment, refresh)
    }
    placeOn(stand.element, stand.place)
    if (stand.session !== stage.sessionId) {
      stage.sessionId = stand.session
      // A moment belongs to the page it happened on.
      stage.moment = null
      stage.queued = null
    }
    signals.follow(stage.sessionId)
    refresh()
  }

  /** The same sprite can cross the host's replacement stack in its mounting batch (D40). */
  function reseat(card: HTMLElement) {
    if (root === null || root.isConnected) return
    const stack = card.closest(COMPOSER_STACK)
    if (stack !== null) placeOn(stack, 'stack')
  }

  function placeOn(element: Element, place: string) {
    if (root === null) return
    if (root.parentNode !== element) {
      // Reparenting can send lostpointercapture to the document rather than the hit area.
      if (poseCycles && stage.press !== null) {
        if (stage.press.lifted) {
          drag?.reset()
          stage.reaction = null
        }
        stage.press = null
      }
      element.appendChild(root)
    }
    anchorStamp.mark(element, place)
    // The home context row uses this mark to leave room for the character.
    const stack = element.closest<HTMLElement>(COMPOSER_STACK)
    if (stack !== standingStack) {
      standingStack?.removeAttribute(MASCOT_STANDING_ATTR)
      standingStack = stack
      standingStack?.setAttribute(MASCOT_STANDING_ATTR, character.name)
    }
  }

  function refresh() {
    if (signals === null) return
    stage.level = signals.read(stage.sessionId)
    step()
  }

  /** A moment happened: it takes the stage, or waits behind a greater one (takeMoment). */
  function onMoment(name: MascotMoment) {
    if (takeMoment(stage, name, Date.now())) step()
  }

  /** A once animation reached its last frame: whoever asked for it lets go. */
  function finish(key: string, now: number) {
    const endedAsleep = knit && key === character.doze && stage.current?.key === key && stage.current.exitAt === undefined && enhanced()
    finishStage(stage, key, now, Math.random, endedAsleep)
  }

  /** Whether the animation choice holds what is on screen now still. */
  function still() {
    return motionReduced() && stage.reaction === null
  }

  /** One frame cell of a sheet: the crop box plus the transparent margin around it. */
  function cellSize(sheet: MascotSheet) {
    return [sheet.box[2] + GUTTER * 2, sheet.box[3] + GUTTER * 2]
  }

  /** The strip translation that puts one frame of a sheet in the window. */
  function frameOffset(sheet: MascotSheet, frame: number) {
    const [cellWidth, cellHeight] = cellSize(sheet)
    const columns = sheet.columns ?? 8
    return `translate(${-((frame % columns) * cellWidth + GUTTER) * 2}px, ${-(Math.floor(frame / columns) * cellHeight + GUTTER) * 2}px)`
  }

  /**
   * Put an animation on the strip: a WAAPI animation whose keyframes hold
   * each frame for its own duration — the character's frame time when the
   * sheet carries none (steps(1) jumps at the slot's end), so a loop runs
   * entirely on the browser's animation engine with no tick of the mascot's
   * own; or the state's still frame, pinned while the motion choice says so. A
   * once animation's end is reported by its `finished`; the deadline
   * schedule() arms is the backstop for a throttled tab.
   */
  function play(strip: HTMLElement, key: string, mode: PlayMode, skipIntro = false) {
    knitRelease = undefined
    if (stage.animation !== null) {
      stage.animation.cancel()
      stage.animation = null
    }
    const sheet = SHEETS[key]
    if (sheet.frozen || still()) {
      strip.style.transform = frameOffset(sheet, sheet.still)
      return
    }
    strip.style.transform = ''
    if (poseCycles && mode === 'loop') {
      stage.animation = playActionCycle(strip, sheet, FRAME_MS, frame => frameOffset(sheet, frame), skipIntro)
      if (stage.animation !== null) return
    }
    const keyframes: Keyframe[] = []
    const frames = playFrames(key)
    let duration: number
    if (sheet.durs === undefined) {
      duration = frames * FRAME_MS
      for (let frame = 0; frame < frames; frame++) {
        keyframes.push({ offset: frame / frames, transform: frameOffset(sheet, frame), easing: 'steps(1)' })
      }
    } else {
      duration = sheet.durs.reduce((sum, ms) => sum + ms, 0)
      let at = 0
      for (let frame = 0; frame < sheet.durs.length; frame++) {
        keyframes.push({ offset: at / duration, transform: frameOffset(sheet, sheet.order?.[frame] ?? frame), easing: 'steps(1)' })
        at += sheet.durs[frame]
      }
    }
    const loop = mode === 'loop' && !sheet.advance
    const edge = loop ? sheet.order?.[0] ?? 0 : sheet.order?.at(-1) ?? frames - 1
    keyframes.push({ offset: 1, transform: frameOffset(sheet, edge) })
    const playing = strip.animate(keyframes, {
      duration,
      iterations: loop ? Infinity : 1,
      fill: 'forwards',
    })
    if (pageHidden()) playing.pause()
    stage.animation = playing
    if (mode !== 'once') return
    playing.finished.then(() => {
      if (stage.animation !== playing || stage.current === null || stage.current.key !== key || stage.current.done === true) return
      stage.current.done = true
      finish(key, Date.now())
      step()
    }, () => {
      // finished rejects on cancel(): a newer animation took the strip.
    })
  }

  /** Read the frame actually on screen, even after a background tab was throttled. */
  function exitAction(strip: HTMLElement, current: NonNullable<typeof stage.current>, next: MascotPick, now: number) {
    const repeating = stage.animation?.effect?.getTiming().iterations === Infinity
    const elapsed = Number(stage.animation?.currentTime ?? 0)
    const frames = knit ? releaseKnit(current, next, now, elapsed, repeating) : beginMascotExit(current, next, now, elapsed, repeating)
    if (frames === null) return
    const sheet = SHEETS[current.key]
    const last = frames[frames.length - 1]
    stage.animation?.cancel()
    strip.style.transform = frameOffset(sheet, last.frame)
    stage.animation = last.at === 0 ? null : strip.animate(poseKeyframes(frames, frame => frameOffset(sheet, frame)), {
      duration: last.at, fill: 'both',
    })
  }

  function releaseKnit(current: NonNullable<typeof stage.current>, next: MascotPick, now: number, elapsed: number, repeating: boolean) {
    if (stage.animation === null) return null
    let visible: number | undefined
    if (current.exitAt !== undefined && knitRelease) {
      if (knitRelease.next === next.key || !knitRelease.seekMs) return null
      // A tap during a handoff can change the destination after the hands
      // have already started moving. Resume from the drawing now on screen.
      const { steps } = knitRelease
      visible = steps[Math.min(steps.length - 1, Math.floor(elapsed / FRAME_MS))].frame
      delete current.exitAt
    } else if (current.done) {
      if (current.key !== 'drag-lift' && current.key !== 'idle-yawn') return null
      visible = playFrames(current.key) - 1
    }
    const { steps, seekMs } = visible === undefined ? knitGirlExit(current.key, elapsed, repeating, next.key)
      : knitGirlTransition(current.key, visible, next.key)
    knitRelease = { next: next.key, steps, seekMs }
    if (stage.reaction) stage.reaction.seekMs = seekMs
    // During a decode the old gesture keeps moving. Re-evaluate its phase
    // on arrival unless a release already owns the strip and its deadline.
    if (steps.length === 1) return null
    current.exitAt = now + steps[steps.length - 1].at
    if (current.mode === 'once' && !current.done) {
      current.done = true
      finish(current.key, now)
    }
    return steps
  }

  function reduceMotion(strip: HTMLElement) {
    drag?.reset()
    if (stage.reaction?.key === 'drag-lift') stage.reaction = { key: 'drag', mode: 'loop', fresh: true }
    if (stage.reaction?.key === 'drag-land') stage.reaction = null
    if (stage.reaction !== null) delete stage.reaction.seekMs
    const current = stage.current
    if (current === null) return
    if (stage.reaction === null && (stage.animation !== null || current.exitAt !== undefined)) play(strip, current.key, current.mode)
    delete current.exitAt
  }

  /**
   * Advance the mascot: settle what is on screen, then arm the one timer
   * at the next moment a time-based decision can flip. Runs on state
   * reads, sheet arrivals, reactions, the reader's hand and that timer —
   * playing itself needs no tick (play()).
   */
  function step() {
    if (root === null || strip === null || stage.level === null) return
    const now = Date.now()
    const moving = enhanced()
    if (poseCycles && !moving) reduceMotion(strip)
    if (stage.current !== null && stage.current.mode === 'once' && stage.current.done !== true && now - stage.current.start >= playMs(stage.current.key)) {
      stage.current.done = true
      finish(stage.current.key, now)
    }
    let next = decideStage(stage, now, stage.level, surroundings())
    const selection = custom?.motion.select(next, stage, now, custom.ready, still(), custom.failed)
    if (selection === null) {
      schedule(now, false)
      return
    }
    if (custom && selection) {
      SHEETS[next.key] = selection.sheet
      custom.display(selection.index, root, !selection.sheet.frozen && !still(), selection.audioClip)
      show(root, strip, next, now)
      if (selection.preload !== undefined) custom.ready(selection.preload)
      schedule(now, false)
      return
    }
    if (poseCycles) {
      // A new request can recover a failed load. Repeated reads of the same
      // signal must not start a retry loop on a missing route.
      if (requested !== next.key) {
        requested = next.key
        sheets.forgetFailure?.(requested)
      }
      if (next.mode === 'loop' && sheets.failed(next.key)) {
        if (stage.reaction?.key === 'drag') stage.reaction = null
        next = { key: 'idle', mode: 'loop', priority: 1 }
      }
    }
    const switching = !custom && (stage.current === null || next.key !== stage.current.key || stage.reaction?.fresh === true)
    if (moving && switching && stage.current !== null) exitAction(strip, stage.current, next, now)
    const settled = knit && stage.current?.exitAt !== undefined ? now >= stage.current.exitAt : switchSettles(stage, next, now)
    // Decode in parallel with a short exit. The old strip holds its final pose if the network is slower.
    const ready = switching && (moving || settled) && sheets.ready(next.key)
    if (switching && settled) {
      if (ready) show(root, strip, next, now)
      // A once animation whose sheet never came counts as played, so the
      // mascot does not wait on it for good.
      else if (next.mode === 'once' && sheets.failed(next.key)) {
        if (stage.reaction !== null) stage.reaction.fresh = false
        finish(next.key, now)
        if (poseCycles) {
          step()
          return
        }
      }
    } else if (!switching && stage.current !== null) {
      // If the signal changed back, let the short exit reach rest and resume
      // the original loop there, without waiting on another status update.
      if (stage.current.exitAt !== undefined) {
        if (now >= stage.current.exitAt) {
          delete stage.current.exitAt
          stage.current.start = now
          play(strip, stage.current.key, stage.current.mode)
        }
      } else if (still() && stage.animation !== null) {
        play(strip, stage.current.key, stage.current.mode)
      } else if (!still() && stage.animation === null && !SHEETS[stage.current.key].frozen) {
        play(strip, stage.current.key, stage.current.mode)
        const playing = stage.animation as Animation | null
        if (playing?.effect?.getTiming().iterations === Infinity) {
          playing.currentTime = (now - stage.current.start) % playMs(stage.current.key)
        }
      }
    }
    schedule(now, switching && !settled)
  }

  function show(root: HTMLElement, strip: HTMLElement, next: MascotPick, now: number) {
    const sheet = SHEETS[next.key]
    const [cellWidth, cellHeight] = cellSize(sheet)
    // Lift's peak and both ends of the swing share the landing's raised pose.
    // A reduced-motion drag has no lift to join from.
    const carriedMs = knitRelease?.next === next.key ? knitRelease.seekMs : stage.reaction?.seekMs ?? 0
    const skipIntro = knit && sheet.loop !== undefined && carriedMs === sheet.loop[0] * FRAME_MS
    const seek = skipIntro ? 0 : knit ? knitGirlSeekMs(next.key, carriedMs) : carriedMs
    stage.current = { ...next, start: now - seek }
    if (stage.reaction !== null && stage.reaction.key === next.key) stage.reaction.fresh = false
    const style = root.style
    sheets.paint(style, next.key, strip)
    style.setProperty('--dsh-claude-mascot-x', String(sheet.box[0]))
    style.setProperty('--dsh-claude-mascot-y', String(sheet.box[1]))
    style.setProperty('--dsh-claude-mascot-w', String(sheet.box[2]))
    // The sprite's height is one custom property every character shares, and
    // its stylesheet reads it beside the window it clips.
    style.setProperty('--dsh-claude-mascot-h', String(sheet.box[3]))
    style.setProperty('--dsh-claude-mascot-cell-w', String(cellWidth))
    style.setProperty('--dsh-claude-mascot-columns', String(sheet.columns ?? 8))
    style.setProperty('--dsh-claude-mascot-strip-h', String(cellHeight * Math.ceil(sheet.frames / (sheet.columns ?? 8))))
    if (!custom) setAttributeIfChanged(root, 'data-animation', next.key)
    play(strip, next.key, next.mode, skipIntro)
    if (seek > 0 && stage.animation !== null) stage.animation.currentTime = seek
    if (!root.hasAttribute('data-ready')) root.setAttribute('data-ready', '')
  }

  /**
   * The one timer, armed at the next moment a time-based decision can flip
   * (nextDecisionAt). Everything else arrives as an event.
   */
  function schedule(now: number, waitSettle: boolean) {
    if (stage.timer !== null) clearTimeout(stage.timer)
    stage.timer = null
    if (pageHidden()) return
    const at = Math.min(nextDecisionAt(stage, now, waitSettle, playMs), custom?.motion.deadline(now, still()) ?? Infinity)
    if (at === Infinity) return
    stage.timer = setTimeout(() => {
      stage.timer = null
      step()
    }, Math.max(at - now, 0))
  }

  /** Capture the repeat at contact: the previous poke may finish during decode. */
  function react(key: string, mode: PlayMode) {
    let seekMs = 0
    if (enhanced() && mode === 'once') {
      if (!knit) seekMs = pokeSeekMs(stage, key, Date.now()) || SHEETS[key].durs![0]
      else if (stage.current?.exitAt !== undefined && knitPoke(key)) seekMs = stage.reaction?.seekMs ?? 0
    }
    stage.reaction = { key, mode, fresh: true, seekMs }
    step()
  }

  function onPressStart(event: PointerEvent) {
    if (event.button !== 0 || (poseCycles && stage.press !== null)) return
    bubble.leave()
    if (enhanced()) {
      sheets.ready('poke-left')
      sheets.ready('poke-right')
      sheets.ready('drag-lift')
      if (knit && stage.clicks.length > 0) sheets.ready('tickle')
    }
    stage.press = { id: event.pointerId, x: event.clientX, y: event.clientY, lifted: false }
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  }

  function onPressMove(event: PointerEvent) {
    const press = stage.press
    if (press === null || event.pointerId !== press.id) return
    const dx = event.clientX - press.x
    const dy = event.clientY - press.y
    if (!press.lifted) {
      if (Math.hypot(dx, dy) < LIFT_PX) return
      press.lifted = true
      stage.clicks = []
      if (enhanced()) {
        react('drag-lift', 'once')
        sheets.ready('drag')
        sheets.ready('drag-land')
      } else react('drag', 'loop')
    }
    if (enhanced()) drag?.move(mascotDragTarget(dx, dy))
  }

  /**
   * The tracked press is over — let go or cancelled: it is cleared, and a
   * lift ends with it. Returns whether it had lifted, or null when the event
   * is not the tracked press.
   */
  function endPress(event: PointerEvent): boolean | null {
    if (stage.press === null || event.pointerId !== stage.press.id) return null
    const lifted = stage.press.lifted
    stage.press = null
    if (lifted) {
      const moving = enhanced()
      if (moving) drag?.move()
      // A quick release can precede even the first decoded lift drawing.
      const raised = stage.current?.key === 'drag' || (stage.current?.key === 'drag-lift' && stage.current.done)
      if (moving && (!knit || raised)) react('drag-land', 'once')
      else {
        stage.reaction = null
        step()
      }
    }
    return lifted
  }

  /** A press let go without a lift pokes the side it landed on or completes a tickle. */
  function onPressEnd(event: PointerEvent) {
    if (endPress(event) !== false) return
    const now = Date.now()
    if (stage.clicks.length > 0 && now - stage.clicks[stage.clicks.length - 1] > TICKLE_GAP_MS) stage.clicks = []
    // Keep the run saturated while the laugh decodes or plays. Further
    // taps refresh the gap without queuing a smile over the third tap.
    if (knit && stage.clicks.length === TICKLE_CLICKS) stage.clicks.pop()
    stage.clicks.push(now)
    if (stage.clicks.length >= TICKLE_CLICKS) {
      if (!knit) stage.clicks = []
      else if (stage.reaction?.key === 'tickle') return
      react('tickle', 'once')
      return
    }
    const box = (event.currentTarget as Element).getBoundingClientRect()
    const side = event.clientX - box.left < box.width / 2 ? 'poke-left' : 'poke-right'
    if (knit && stage.clicks.length > 1 && stage.reaction?.key === side) return
    react(side, 'once')
  }

  /** A cancelled press never pokes; endPress has already ended a lift. */
  function onPressCancel(event: PointerEvent) {
    endPress(event)
  }

  /**
   * The reader is at the page: a sleeping mascot wakes up, startled unless
   * stillness was asked for. The hook fires once at the wake (a quiet
   * reader's pointer sweep only rewrites quietSince), so the scheduler's
   * pointer and key paths stay cheap.
   */
  function onActivity() {
    stage.quietSince = Date.now()
    if (!stage.asleep) return
    stage.asleep = false
    stage.waking = !motionReduced()
    step()
  }

  /** The page shows no stand: the mascot leaves it, and its reading stops. */
  function release() {
    custom?.motion.reset()
    custom?.silence()
    if (stage.timer !== null) clearTimeout(stage.timer)
    if (stage.animation !== null) stage.animation.cancel()
    drag?.reset()
    requested = null
    bubble.leave()
    if (root !== null && root.parentNode !== null) root.parentNode.removeChild(root)
    anchorStamp.release()
    standingStack?.removeAttribute(MASCOT_STANDING_ATTR)
    standingStack = null
    if (signals !== null) signals.dispose()
    signals = null
    stage = freshStage(Date.now())
  }

  function dispose() {
    stopVisibility()
    release()
    sheets.dispose()
    bubble.dispose()
    drag = null
    root = null
    sprite = null
    strip = null
  }

  function standingElement() {
    return root?.isConnected && root.hasAttribute('data-ready') ? root : null
  }

  return { sync, reseat, release, onActivity, dispose, standingElement }
}
