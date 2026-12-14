import * as React from 'react'
import { DEPLOY_ROOT, assetUrlUnder } from '@dsh-claude-style/contracts/routes'
import { CLAUDE_GIRL_SHEET_URLS } from 'virtual:dsh-claude-style/generated'
import { motionReduced } from '../../core/prefs'
import { createModalHost, ModalFrame } from '../../shared/modal-host'
import { copy } from './copy'
import { actionExit, isGestureStrip, playActionCycle, poseKeyframes } from './action-cycle'
import { animatePreview, frameTranslate } from './preview-animation'
import { CLAUDE_GIRL_ACTIONS, CLAUDE_GIRL_FRAME_MS, CLAUDE_GIRL_SHEETS } from './sheets'
import type { ClaudeGirlAction } from './sheets'

const cellPx = 3

type Exit = (done: () => void) => void

/** Keep playback in a script-free HTML document; the host owns focus and all controls (D43). */
function ActionPlayer({ action, startPaused, exit }: { action: ClaudeGirlAction, startPaused: boolean, exit: React.MutableRefObject<Exit | null> }) {
  const [paused, setPaused] = React.useState(startPaused)
  const sheet = CLAUDE_GIRL_SHEETS[action]
  const [body, setBody] = React.useState<HTMLElement | null>(null)
  const [animation, setAnimation] = React.useState<Animation | null>(null)
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    if (!body) return
    const strip = body.ownerDocument.createElement('img')
    strip.width = sheet.box[2] * sheet.columns * cellPx
    strip.style.imageRendering = 'pixelated'
    strip.alt = copy(`action-${action}`)
    strip.src = assetUrlUnder(CLAUDE_GIRL_SHEET_URLS[action], DEPLOY_ROOT)
    body.append(strip)
    let playing: Animation | undefined
    strip.decode().then(() => {
      if (!strip.isConnected) return
      const spec = { sheet, frameMs: CLAUDE_GIRL_FRAME_MS, gutter: 0, cellPx }
      const translate = (frame: number) => frameTranslate(spec, frame)
      const cycle = playActionCycle(strip, action, translate)
      // A gesture's two idle bookends form a single beat when replayed here.
      const gesture = isGestureStrip(action)
      const active = cycle ?? animatePreview(strip, gesture ? {
        ...spec, sheet: { ...sheet, frames: sheet.frames - 1, durs: sheet.durs.slice(0, -1) },
      } : spec)
      playing = active
      active.pause()
      setAnimation(active)
      if (cycle || gesture) exit.current = done => {
        if (active.playState === 'paused' || motionReduced()) return done()
        const steps = actionExit(action, Number(active.currentTime), active.effect?.getTiming().iterations === Infinity)
        const duration = steps[steps.length - 1].at
        if (duration === 0) return done()
        setAnimation(null)
        active.cancel()
        playing = strip.animate(poseKeyframes(steps, translate), { duration, fill: 'both' })
        playing.onfinish = done
      }
    }, () => {
      if (!strip.isConnected) return
      strip.remove()
      setFailed(true)
    })
    return () => {
      exit.current = null
      if (playing) {
        playing.onfinish = null
        playing.cancel()
      }
      strip.remove()
    }
  }, [body, action, sheet, exit])

  React.useEffect(() => {
    if (paused) animation?.pause()
    else animation?.play()
  }, [animation, paused])

  const label = copy(`action-${action}`)
  return React.createElement('div', { className: 'dsh-claude-mascot-screen' },
    React.createElement('iframe', {
      title: label,
      tabIndex: -1,
      width: sheet.box[2] * cellPx,
      height: sheet.box[3] * cellPx,
      srcDoc: '<!doctype html><body style="margin:0;overflow:hidden">',
      onLoad: (event: React.SyntheticEvent<HTMLIFrameElement>) => setBody(event.currentTarget.contentDocument!.body),
    }),
    React.createElement('div', { className: 'dsh-claude-mascot-tools' },
      React.createElement('strong', null, label),
      failed ? React.createElement('span', { role: 'alert' }, copy('mascotLoadError'))
        : React.createElement('button', {
          type: 'button', className: 'dsh-claude-preview-card-action', disabled: !animation, onClick: () => setPaused(!paused),
        }, copy(paused ? 'mascotPlay' : 'mascotPause')),
    ),
  )
}

function ActionPreview({ close }: { close(): void }) {
  const [selection, select] = React.useState<{ action: ClaudeGirlAction, take: number }>({ action: 'idle', take: 0 })
  const exit = React.useRef<Exit | null>(null)
  const pending = React.useRef<ClaudeGirlAction | null>(null)
  function choose(action: ClaudeGirlAction) {
    // Further clicks during release only replace the destination.
    const leaving = pending.current !== null
    pending.current = action
    if (leaving) return
    const show = () => {
      const target = pending.current!
      pending.current = null
      select(previous => ({ action: target, take: previous.take + 1 }))
    }
    if (exit.current) exit.current(show)
    else show()
  }
  const title = copy('mascotPreviewTitle')
  return React.createElement(
    ModalFrame,
    { label: title, closeLabel: copy('mascotClose'), panelClass: 'dsh-claude-mascot-preview', close },
    React.createElement('h2', null, title),
    React.createElement(ActionPlayer, {
      key: selection.take, action: selection.action, exit, startPaused: selection.take === 0 && motionReduced(),
    }),
    React.createElement('div', { className: 'dsh-claude-mascot-actions', role: 'group', 'aria-label': copy('mascotPreview') },
      CLAUDE_GIRL_ACTIONS.map(action => React.createElement('button', {
        key: action,
        type: 'button',
        'aria-pressed': selection.action === action,
        onClick: () => choose(action),
      }, copy(`action-${action}`))),
    ),
  )
}

const preview = createModalHost('mascot-actions', ActionPreview)

export function MascotPreviewButton() {
  React.useEffect(() => preview.close, [])
  return React.createElement('button', {
    type: 'button', className: 'dsh-claude-preview-card-action', 'aria-haspopup': 'dialog', onClick: () => preview.open({}),
  }, copy('mascotPreview'))
}
