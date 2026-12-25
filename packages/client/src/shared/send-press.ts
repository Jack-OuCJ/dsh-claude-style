import { COMPOSER_CARD_SELECTOR, COMPOSER_TRAILING_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { conversationSession, findComposerInput, observeSession } from '@dsh-claude-style/engine/host'
import { notifyAll } from '@dsh-claude-style/engine/notify'

/** A local press can only account for a host submission within this window (D118). */
export const CHAT_ORIGIN_TTL_MS = 1500

const listeners: (() => void)[] = []
let pressedAt = Number.NEGATIVE_INFINITY
let stopSession: (() => void) | null = null

/** Includes the interval when the composer has shrunk and the echo is still due (D118). */
export function sendPressRecent(): boolean {
  return performance.now() - pressedAt < CHAT_ORIGIN_TTL_MS
}

/** React clears the draft during submission. Capture intent here; only a host row confirms it (D43). */
function onKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
  const input = findComposerInput()
  if (input !== null && event.target instanceof Node && input.contains(event.target)) notePress(input)
}

export const COMPOSER_PRIMARY_SELECTOR = `${COMPOSER_TRAILING_SELECTOR} button[data-dsh-claude-part~="composer-primary"]`

/** D3: the stop glyph is a rectangle; submit, queue and steer use an arrow. */
export function primaryAction(button: HTMLElement) {
  return button.querySelector('svg rect') !== null ? 'stop' : 'send'
}

function onClick(event: MouseEvent) {
  if (!(event.target instanceof Element)) return
  const button = event.target.closest<HTMLElement>(COMPOSER_PRIMARY_SELECTOR)
  if (button === null || primaryAction(button) !== 'send') return
  const card = button.closest(COMPOSER_CARD_SELECTOR)
  if (card === null) return
  const input = findComposerInput()
  if (input !== null && card.contains(input)) notePress(input)
}

function notePress(input: HTMLElement) {
  if ((input.textContent ?? '').trim() === '') return
  pressedAt = performance.now()
  notifyAll(listeners)
}

/** Follow, bubble entrance and waiting line can each be disabled independently (D40, D76). */
export function observeSendPress(callback: () => void): () => void {
  if (listeners.length === 0) {
    let session = conversationSession()
    stopSession = observeSession(next => {
      // Sending from the hero creates the first session and carries its own press into it (D91).
      if (session !== null || next === null) pressedAt = Number.NEGATIVE_INFINITY
      session = next
    })
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('click', onClick, true)
  }
  listeners.push(callback)
  return () => {
    const index = listeners.indexOf(callback)
    if (index === -1) return
    listeners.splice(index, 1)
    if (listeners.length !== 0) return
    stopSession?.()
    stopSession = null
    pressedAt = Number.NEGATIVE_INFINITY
    document.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('click', onClick, true)
  }
}
