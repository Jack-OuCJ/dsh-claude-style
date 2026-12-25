import * as React from 'react'
import { MASCOT_BRAND, MASCOT_MODEL, MASCOT_OFF, MASCOT_PACK } from '../../constants'
import { pageHidden, subscribePageHidden } from '../../core/page-visibility'
import { resolveMascot } from '../../core/prefs'
import { useMotionReduced } from '../../shared/page-state'
import { PREVIEW_CARD_CLASS, PREVIEW_PICKER_CLASS, activateOnCardKey } from '../../shared/preview-cards'
import { ClaudeStyleSwitch } from '../../shared/settings-switch'
import { copy } from './copy'
import { MascotPreviewButton } from './action-preview'
import { animatePreview, frameTranslate } from './preview-animation'
import { cards, characters } from './preview-characters'
import type { MascotName } from './mascot-player'
import { PackSettings } from './pack-settings'
import type { SettingsControlsOf, SettingsRowView } from '../../core/feature'
import type manifest from './mascot.manifest'

/**
 * The mascot settings row controls (D76): the action preview and switch in
 * the header, with character cards below while enabled. Following the
 * theme marks the active brand's character as "following theme"; picking any
 * character pins it and offers a button to follow the theme again, matching
 * the colour cards (features/settings/palette-cards.ts).
 */

export const controls: SettingsControlsOf<typeof manifest> = {
  'mascot-toggle': MascotToggle,
  'mascot-picker': MascotPicker,
}

function MascotSpritePreview(props: { spec: typeof cards[number], reduced: boolean }) {
  const { spec, reduced } = props
  const stageRef = React.useRef<HTMLSpanElement | null>(null)
  const stripRef = React.useRef<HTMLSpanElement | null>(null)

  React.useEffect(() => {
    const strip = stripRef.current
    if (strip === null) return
    if (reduced) {
      strip.style.transform = frameTranslate(spec, spec.sheet.still)
      return
    }
    strip.style.transform = ''
    const animation = animatePreview(strip, spec)
    let hidden = pageHidden()
    let visible = true
    const syncPlayback = () => {
      if (hidden || !visible) animation.pause()
      else animation.play()
    }
    const stopVisibility = subscribePageHidden(nextHidden => {
      hidden = nextHidden
      syncPlayback()
    })
    const stage = stageRef.current
    let observer: IntersectionObserver | null = null
    if (stage !== null && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(entries => {
        const entry = entries[entries.length - 1]
        if (entry === undefined) return
        visible = entry.isIntersecting
        syncPlayback()
      })
      observer.observe(stage)
    }
    syncPlayback()
    return () => {
      stopVisibility()
      observer?.disconnect()
      animation.cancel()
    }
  }, [spec, reduced])

  const windowStyle = {
    width: `${spec.sheet.box[2] * spec.cellPx}px`,
    height: `${spec.sheet.box[3] * spec.cellPx}px`,
  } as React.CSSProperties

  const stripStyle = {
    '--dsh-claude-mascot-preview-sheet': `url("${spec.body}")`,
    '--dsh-claude-mascot-preview-ink': spec.ink && `url("${spec.ink}")`,
    width: `${spec.width}px`,
    height: `${spec.height}px`,
    backgroundSize: `${spec.width}px auto`,
    transform: frameTranslate(spec, spec.sheet.still),
  } as React.CSSProperties

  return React.createElement(
    'span',
    { ref: stageRef, className: 'dsh-claude-mascot-card-stage', 'data-mascot': spec.id, 'aria-hidden': 'true' },
    React.createElement(
      'span',
      { className: 'dsh-claude-mascot-card-window', style: windowStyle },
      React.createElement('span', { ref: stripRef, className: 'dsh-claude-mascot-card-strip', 'data-mascot': spec.id, style: stripStyle }),
    ),
  )
}

function MascotToggle(props: SettingsRowView) {
  const active = resolveMascot(props.prefs)
  return React.createElement('div', { className: 'dsh-claude-mascot-tools' },
    active === MASCOT_OFF || active === MASCOT_MODEL || active === MASCOT_PACK ? null : React.createElement(MascotPreviewButton, { id: active }),
    React.createElement(ClaudeStyleSwitch, {
      on: active !== MASCOT_OFF,
      disabled: props.disabled,
      label: copy('mascotTitle'),
      onPick(next: boolean) {
        props.write({ mascot: next ? MASCOT_BRAND : MASCOT_OFF })
      },
    }),
  )
}

function MascotPicker(props: SettingsRowView) {
  const { prefs, write, disabled } = props
  const reduced = useMotionReduced()

  if (prefs.mascot === MASCOT_OFF) return null

  const following = prefs.mascot === MASCOT_BRAND
  const active = resolveMascot(prefs)
  const pick = (id: MascotName) => { if (!disabled) write({ mascot: id }) }
  const follow = () => { if (!disabled) write({ mascot: MASCOT_BRAND }) }

  return React.createElement(
    React.Fragment,
    null,
    React.createElement(
      'div',
      { className: `${PREVIEW_PICKER_CLASS} dsh-claude-mascot-cards`, role: 'group', 'aria-label': copy('mascotTitle') },
      cards.map(spec => {
        const selected = spec.id === active
        const label = copy(characters[spec.id].labelKey)
        return React.createElement(
          'div',
          {
            key: spec.id,
            className: `${PREVIEW_CARD_CLASS} dsh-claude-mascot-card`,
            role: 'button',
            tabIndex: disabled ? -1 : 0,
            'data-mascot': spec.id,
            'data-active': selected ? '' : undefined,
            'aria-pressed': selected ? 'true' : 'false',
            'aria-disabled': disabled ? 'true' : undefined,
            'aria-label': label,
            onClick: () => { if (!selected) pick(spec.id) },
            onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => activateOnCardKey(event, () => { if (!selected) pick(spec.id) }),
          },
          React.createElement(MascotSpritePreview, { spec, reduced }),
          React.createElement('span', { className: 'dsh-claude-settings-card-label' }, label),
          React.createElement(
            'span',
            { className: 'dsh-claude-preview-card-actions' },
            selected && following
              ? React.createElement('span', { className: 'dsh-claude-preview-card-tag', 'data-state': 'following' }, copy('mascotFollowingTheme'))
              : null,
            selected && !following
              ? React.createElement('button', {
                type: 'button',
                className: 'dsh-claude-preview-card-action',
                'data-action': 'follow-theme',
                disabled,
                onClick(event: React.MouseEvent<HTMLButtonElement>) {
                  event.stopPropagation()
                  follow()
                },
              }, copy('mascotFollowTheme'))
              : null,
          ),
        )
      }),
    ),
    React.createElement(PackSettings, props),
  )
}
