import * as React from 'react'
import { DEPLOY_ROOT, assetUrlUnder } from '@dsh-claude-style/contracts/routes'
import { CLAUDE_GIRL_SHEET_URLS } from 'virtual:dsh-claude-style/generated'
import { motionReduced } from '../../core/prefs'
import { createModalHost, ModalFrame } from '../../shared/modal-host'
import { copy } from './copy'
import { animatePreview } from './preview-animation'
import { CLAUDE_GIRL_ACTIONS, CLAUDE_GIRL_FRAME_MS, CLAUDE_GIRL_SHEETS } from './sheets'
import type { ClaudeGirlAction } from './sheets'

const cellPx = 3

/** Keep playback in a script-free HTML document; the host owns focus and all controls (D43). */
function ActionPlayer({ action, startPaused }: { action: ClaudeGirlAction, startPaused: boolean }) {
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
      playing = animatePreview(strip, { sheet, frameMs: CLAUDE_GIRL_FRAME_MS, gutter: 0, cellPx })
      playing.pause()
      setAnimation(playing)
    }, () => {
      if (!strip.isConnected) return
      strip.remove()
      setFailed(true)
    })
    return () => {
      playing?.cancel()
      strip.remove()
    }
  }, [body, action, sheet])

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
          type: 'button', className: 'dsh-claude-preview-card-action', onClick: () => setPaused(!paused),
        }, copy(paused ? 'mascotPlay' : 'mascotPause')),
    ),
  )
}

function ActionPreview({ close }: { close(): void }) {
  const [selection, select] = React.useState<{ action: ClaudeGirlAction, take: number }>({ action: 'idle', take: 0 })
  const title = copy('mascotPreviewTitle')
  return React.createElement(
    ModalFrame,
    { label: title, closeLabel: copy('mascotClose'), panelClass: 'dsh-claude-mascot-preview', close },
    React.createElement('h2', null, title),
    React.createElement(ActionPlayer, {
      key: selection.take, action: selection.action, startPaused: selection.take === 0 && motionReduced(),
    }),
    React.createElement('div', { className: 'dsh-claude-mascot-actions', role: 'group', 'aria-label': copy('mascotPreview') },
      CLAUDE_GIRL_ACTIONS.map(action => React.createElement('button', {
        key: action,
        type: 'button',
        'aria-pressed': selection.action === action,
        onClick: () => select(previous => ({ action, take: previous.take + 1 })),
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
