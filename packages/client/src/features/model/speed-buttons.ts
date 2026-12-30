import { COMPOSER_CARD_SELECTOR, MODEL_SPEED_STATUS_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { setAttributeIfChanged } from '@dsh-claude-style/engine/dom'
import { activeLocale } from '../../core/i18n'
import { motionMs } from '../../shared/motion'
import { copy } from './copy'
import type { createSpeedCycle, Speed } from './speed-cycle'

const BOLT = '<path d="M13.8 2 4 13.5h7L9.8 22 20 10.2h-7.1Z"/>'
const DOUBLE_BOLT = `<g transform="translate(-1.6 -.8) scale(.8)">
  <path d="M4.6 17.4 15 5.3c1.2-1.4 3.3-.3 2.9 1.4L16.6 12h6.5c1.6 0 2.3 1.8 1.3 3L13.5 27.5c-1.1 1.4-3.2.3-2.8-1.4l1.3-5.5H6.1c-1.9 0-2.7-1.8-1.5-3.2Z" stroke="none"/>
  <path d="m20.6 6.3.8-.9c.6-.7 1.7-.2 1.5.7L21.3 13h7c.9 0 1.3 1 .7 1.7L18.4 26.8" fill="none" stroke-width="2.1"/>
</g>`

const names = { standard: 'speedStandard', fast: 'speedFast', ultrafast: 'speedUltrafast' } as const

function makeButton(place: 'seat' | 'panel', activate: () => void) {
  const node = document.createElement('button')
  node.type = 'button'
  node.className = `dsh-claude-speed dsh-claude-speed-${place}`
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  icon.setAttribute('viewBox', '0 0 24 24')
  icon.setAttribute('aria-hidden', 'true')
  const caption = document.createElement('span')
  caption.setAttribute('aria-hidden', 'true')
  node.append(icon, caption)
  node.addEventListener('click', event => {
    event.stopPropagation()
    activate()
  })
  return {
    node,
    paint(speed: Speed, label: string, action: string, disabled: boolean) {
      if (node.dataset.speed !== speed) {
        node.dataset.speed = speed
        icon.innerHTML = speed === 'ultrafast' ? DOUBLE_BOLT : BOLT
      }
      if (caption.textContent !== label) caption.textContent = label
      setAttributeIfChanged(node, 'aria-label', action)
      if (node.disabled !== disabled) node.disabled = disabled
    },
  }
}

/** Both nodes survive directory updates so a second press keeps the same hit target and focus. */
export function createSpeedButtons(cycle: ReturnType<typeof createSpeedCycle>) {
  const seat = makeButton('seat', () => { cycle.activate(); hint() })
  const panel = makeButton('panel', cycle.activate)
  let status: Element | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  function hideHint() {
    clearTimeout(timer)
    seat.node.removeAttribute('data-hint')
  }
  function hint() {
    clearTimeout(timer)
    seat.node.setAttribute('data-hint', '')
    timer = setTimeout(hideHint, motionMs('--dsh-claude-period-hold'))
  }
  seat.node.addEventListener('pointerenter', hint)
  seat.node.addEventListener('pointerleave', hideHint)
  seat.node.addEventListener('focus', hint)
  seat.node.addEventListener('blur', hideHint)

  function replaceStatus(next: Element | null) {
    if (status === next) return
    status?.removeAttribute('hidden')
    status?.removeAttribute('data-dsh-claude-speed-replaced')
    status = next?.hasAttribute('hidden') ? null : next
    status?.setAttribute('data-dsh-claude-speed-replaced', '')
    status?.setAttribute('hidden', '')
  }
  function clear() {
    hideHint()
    replaceStatus(null)
    seat.node.remove()
    panel.node.remove()
  }
  return {
    sync(box: HTMLElement | null) {
      const state = box && cycle.read()
      if (!box || !state) return clear()
      const { speed, next, disabled } = state
      const name = (tier: Speed) => tier === 'ultrafast' && activeLocale().startsWith('zh')
        ? copy('speedUltrafast') : cycle.label(tier) ?? copy(names[tier])
      const label = name(speed)
      const action = copy('speedCycle', { current: label, next: name(next) })
      seat.paint(speed, label, action, disabled)
      panel.paint(speed, label, action, disabled)
      if (seat.node.parentElement !== box) box.prepend(seat.node)
      replaceStatus(box.closest(COMPOSER_CARD_SELECTOR)?.querySelector(MODEL_SPEED_STATUS_SELECTOR) ?? null)
    },
    effortSpeed: () => seat.node.isConnected ? panel.node : null,
    dispose() { clear(); cycle.dispose() },
  }
}
