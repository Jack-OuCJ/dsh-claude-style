import * as React from 'react'
import { MASCOT_CLAUDEGIRL, MASCOT_DEEPY, MASCOT_KNITGIRL } from '../../constants'
import { motionReduced } from '../../core/prefs'
import { createModalHost, ModalFrame } from '../../shared/modal-host'
import { usePageAppearance } from '../../shared/page-state'
import { actionLabel, copy } from './copy'
import { actionExit, isGestureStrip, playActionCycle, poseKeyframes } from './action-cycle'
import { knitGirlExit, knitGirlTransition } from './knit-girl-motion'
import { animatePreview, frameTranslate } from './preview-animation'
import { characters, previewStrip } from './preview-characters'
import type { BuiltinMascotName } from './mascot-player'

function prepareStrip(body: HTMLElement, spec: ReturnType<typeof previewStrip>, label: string) {
  const doc = body.ownerDocument
  const image = doc.createElement('img')
  image.width = spec.width
  image.height = spec.height
  image.style.display = 'block'
  image.style.imageRendering = spec.id === MASCOT_DEEPY || spec.id === MASCOT_KNITGIRL ? 'auto' : 'pixelated'
  image.alt = label
  image.src = spec.body
  if (!spec.ink) return { strip: image, ready: image.decode() }

  // One transform keeps the crab's shell and tinted props on the same frame.
  const strip = doc.createElement('div')
  strip.style.position = 'relative'
  strip.style.width = `${spec.width}px`
  const mask = doc.createElement('img')
  mask.src = spec.ink
  const ink = doc.createElement('span')
  ink.style.position = 'absolute'
  ink.style.inset = '0'
  ink.style.background = 'currentColor'
  ink.style.mask = `url("${spec.ink}") no-repeat 0 0 / 100% 100%`
  ink.style.imageRendering = 'pixelated'
  strip.append(image, ink)
  return { strip, ready: Promise.all([image.decode(), mask.decode()]) }
}

function playStrip(strip: HTMLElement, spec: ReturnType<typeof previewStrip>, action: string, seekMs: number) {
  const { sheet } = spec
  const translate = (frame: number) => frameTranslate(spec, frame)
  const skipIntro = Boolean(sheet.loop && seekMs >= sheet.loop[0] * spec.frameMs)
  const cycle = playActionCycle(strip, sheet, spec.frameMs, translate, skipIntro)
  // Claude Lady's two idle bookends form a single beat on replay.
  const gesture = spec.id === MASCOT_CLAUDEGIRL && isGestureStrip(action)
  const knit = spec.id === MASCOT_KNITGIRL
  const active = cycle ?? animatePreview(strip, gesture ? {
    ...spec, sheet: { ...sheet, frames: sheet.frames - 1, durs: sheet.durs?.slice(0, -1) },
  } : spec)
  if (seekMs && !skipIntro) active.currentTime = Math.ceil(seekMs * 1000) / 1000
  let playing = active
  let releasePath: number[] | undefined

  async function release(next: string) {
    if (!knit && playing !== active) {
      await playing.finished
      return 0
    }
    if ((!cycle && !gesture && !knit) || (!knit && active.playState === 'paused') || motionReduced()) return 0
    const elapsed = Number(playing.currentTime)
    const repeating = playing.effect!.getTiming().iterations === Infinity
    const position = Math.floor(elapsed / spec.frameMs)
    const visible = releasePath?.[Math.min(position, releasePath.length - 1)]
    const transition = !knit ? { steps: actionExit(action, elapsed, repeating), seekMs: 0 }
      : visible === undefined ? knitGirlExit(action, elapsed, repeating, next) : knitGirlTransition(action, visible, next)
    const { steps } = transition
    const duration = steps[steps.length - 1].at
    if (knit) releasePath = steps.map(step => step.frame)
    if (duration === 0) {
      if (knit) playing.pause()
      return transition.seekMs
    }
    playing.cancel()
    playing = strip.animate(poseKeyframes(steps, translate), { duration, fill: 'both' })
    await playing.finished
    return transition.seekMs
  }
  return { active, release, cancel: () => playing.cancel() }
}

/** Keep playback in a script-free HTML document; the host owns focus and all controls (D43). */
function ActionPlayer({ id, action, take }: { id: BuiltinMascotName, action: string, take: number }) {
  const [paused, setPaused] = React.useState(motionReduced)
  const spec = React.useMemo(() => previewStrip(id, action, characters[id].actionPx), [id, action])
  const label = actionLabel(id, action)
  const appearance = usePageAppearance()
  const [body, setBody] = React.useState<HTMLElement | null>(null)
  const player = React.useRef<ReturnType<typeof playStrip> | null>(null)
  const [shown, show] = React.useState(action)
  const [loading, setLoading] = React.useState(true)
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    // Host tokens do not cross the iframe boundary (D9).
    const frame = body?.ownerDocument.defaultView?.frameElement
    if (spec.ink && body && frame) body.style.color = getComputedStyle(frame).color
  }, [body, appearance, spec])

  React.useLayoutEffect(() => () => {
    player.current?.cancel()
    player.current = null
  }, [body])

  React.useLayoutEffect(() => {
    if (!body) return
    let current = true
    setFailed(false)
    setLoading(true)
    // Decode off screen during the release. Keep the previous drawing in
    // the same iframe until both are ready, including on a slow connection.
    const { strip, ready } = prepareStrip(body, spec, label)
    Promise.all([ready, player.current?.release(action)]).then(([, seek]) => {
      if (!current) return
      player.current?.cancel()
      body.replaceChildren(strip)
      player.current = playStrip(strip, spec, action, seek ?? 0)
      const startPaused = take === 0 && motionReduced()
      if (startPaused) player.current.active.pause()
      setPaused(startPaused)
      show(action)
      setLoading(false)
    }, () => {
      // D12: only the selected take reports a failed image. Closing the
      // dialog also rejects the release animation's finished promise.
      if (!current) return
      setFailed(true)
    })
    return () => { current = false }
  }, [body, action, spec, label, take])

  function toggle() {
    if (paused) player.current?.active.play()
    else player.current?.active.pause()
    setPaused(!paused)
  }

  const { box } = characters[id].sheets[shown]
  return React.createElement('div', { className: 'dsh-claude-mascot-screen', 'data-mascot': id },
    React.createElement('iframe', {
      title: actionLabel(id, shown),
      tabIndex: -1,
      width: box[2] * spec.cellPx,
      height: box[3] * spec.cellPx,
      srcDoc: '<!doctype html><body style="margin:0;overflow:hidden">',
      onLoad: (event: React.SyntheticEvent<HTMLIFrameElement>) => setBody(event.currentTarget.contentDocument!.body),
    }),
    React.createElement('div', { className: 'dsh-claude-mascot-tools' },
      React.createElement('strong', null, label),
      failed ? React.createElement('span', { role: 'alert' }, copy('mascotLoadError'))
        : React.createElement('button', {
          type: 'button', className: 'dsh-claude-preview-card-action', disabled: loading, onClick: toggle,
        }, copy(paused ? 'mascotPlay' : 'mascotPause')),
    ),
  )
}

function ActionPreview({ id, close }: { id: BuiltinMascotName, close(): void }) {
  const [selection, select] = React.useState({ action: 'idle', take: 0 })
  const title = copy('mascotPreviewTitle', { name: copy(characters[id].labelKey) })
  return React.createElement(
    ModalFrame,
    { label: title, closeLabel: copy('mascotClose'), panelClass: 'dsh-claude-mascot-preview', close },
    React.createElement('h2', null, title),
    React.createElement(ActionPlayer, { id, ...selection }),
    React.createElement('div', { className: 'dsh-claude-mascot-actions', role: 'group', 'aria-label': copy('mascotPreview') },
      Object.keys(characters[id].sheets).map(action => React.createElement('button', {
        key: action,
        type: 'button',
        'data-action': action,
        'aria-pressed': selection.action === action,
        onClick: () => select(previous => ({ action, take: previous.take + 1 })),
      }, actionLabel(id, action))),
    ),
  )
}

const preview = createModalHost<{ id: BuiltinMascotName }>('mascot-actions', ActionPreview)

export function MascotPreviewButton({ id }: { id: BuiltinMascotName }) {
  React.useEffect(() => preview.close, [id])
  return React.createElement('button', {
    type: 'button', className: 'dsh-claude-preview-card-action', 'aria-haspopup': 'dialog', onClick: () => preview.open({ id }),
  }, copy('mascotPreview'))
}
