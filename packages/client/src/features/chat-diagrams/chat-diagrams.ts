import { createElement as h, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CHAT_ANSWER_ROW_SELECTOR, THINK_ROW_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { CHAT_FENCE_SLOT, type ChatMarkdownFence } from '@dsh-claude-style/contracts/markdown'
import { registerSlotEntries } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'
import { createCopy } from '../../core/i18n'
import COPY from './chat-diagrams.copy.json'
import { acceptsDiagram } from './protocol'
import type { DiagramResult } from './protocol'
import { createRenderer } from './renderer'
import { observeLayout } from './theme'

const copy = createCopy(COPY)

type Fence = ChatMarkdownFence<ReactNode>

// chat-fold owns aria-expanded controls and animates their next sibling.
// Source visibility is a toggle on this reader's toolbar.
function tool(label: string, path: string, onClick: () => void, pressed?: boolean) {
  return h('button', { type: 'button', title: label, 'aria-label': label, 'aria-pressed': pressed, onClick },
    h('svg', { width: 17, height: 17, viewBox: '0 0 24 24', 'aria-hidden': true },
      h('path', { d: path, fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' })))
}

/** Adapted from Smart UI's Mermaid effect (8c4f1d5, MIT). One effect owns the
 * result of one fence. Changes to the source remount the entire reader. */
function Diagram({ code, meta, children, renderer }: Fence & { renderer: ReturnType<typeof createRenderer> }) {
  const box = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [result, setResult] = useState<DiagramResult | null>()
  const [source, setSource] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const [position, setPosition] = useState(0)
  useEffect(() => {
    const element = box.current!
    // The same delegate can mount inside a reasoning disclosure while the answer is still streaming (D3).
    if (!element.closest(CHAT_ANSWER_ROW_SELECTOR) || element.closest(THINK_ROW_SELECTOR)) return
    if (!acceptsDiagram(code)) {
      setResult(null)
      return
    }
    let pending: AbortController | undefined
    const stop = observeLayout(element, layout => {
      pending?.abort()
      pending = new AbortController()
      const { signal } = pending
      const done = (output: DiagramResult | null) => {
        if (!signal.aborted) setResult(output)
      }
      // A transport failure has the same per-fence recovery as invalid syntax (D12).
      renderer.render({ ...layout, source: code, steps: meta?.trim() === 'steps' }, signal).then(done, () => done(null))
    })
    return () => {
      pending?.abort()
      stop()
    }
  }, [code, meta, renderer])

  if (!result) return h('div', { ref: box },
    result === null && h('span', { role: 'status' }, copy('failure')), children)

  const { steps, title, width } = result
  const index = position < steps.length ? position : 0
  const step = steps[index]
  const last = index === steps.length - 1
  const label = title || copy('diagram')
  // SVG image mode keeps its styles, ids and links out of the host document.
  const image = h('img', {
    src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(step?.svg ?? result.svg)}`,
    alt: label, width: Math.ceil(width), onError: () => setResult(null),
  })
  return h('div', { ref: box, className: 'dsh-claude-diagram' },
    h('div', { className: 'dsh-claude-diagram-tools' },
      tool(copy(source ? 'hide' : 'source'), 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16', () => setSource(!source), source),
      tool(copy('zoom'), 'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6', () => { setZoomed(true); dialog.current?.showModal() })),
    h('div', { className: 'dsh-claude-diagram-card' },
      h('div', { className: 'dsh-claude-diagram-view' }, image),
      step && h('div', { className: 'dsh-claude-diagram-steps' },
        h('button', { type: 'button', onClick: () => setPosition(last ? 0 : index + 1) }, copy(last ? 'restart' : 'next')),
        h('span', null, `${index + 1} / ${steps.length}`),
        h('span', { 'aria-live': 'polite' }, step.text))),
    source && children,
    h('dialog', { ref: dialog, 'aria-label': label, onClose: () => setZoomed(false) },
      h('div', { className: 'dsh-claude-diagram-tools' },
        tool(copy('close'), 'M6 6l12 12M6 18 18 6', () => dialog.current?.close())),
      h('div', { className: 'dsh-claude-diagram-view', tabIndex: 0 }, zoomed && image)))
}

export function install(ctx: HostContext) {
  const renderer = createRenderer()
  function DiagramFence(props: Fence) {
    const { lang, streaming, children, code, meta, sessionId } = props
    if (lang !== 'mermaid' || streaming !== false) return children
    return h(Diagram, { ...props, renderer, key: JSON.stringify([sessionId, code, meta]) })
  }
  const fiber = registerSlotEntries(ctx, [{
    options: { name: CHAT_FENCE_SLOT, key: 'mermaid', id: 'dsh-claude-style/fence/mermaid' },
    component: DiagramFence,
  }], 'dsh-claude-style: chat diagrams')
  return () => {
    renderer.dispose()
    fiber?.dispose()
  }
}
