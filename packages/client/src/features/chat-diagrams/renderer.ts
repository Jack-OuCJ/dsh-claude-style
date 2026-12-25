import { MERMAID_CHUNK } from '@dsh-claude-style/contracts/markdown'
import { importChunk } from 'virtual:dsh-claude-style/chunk-modules'
import type { DiagramRequest, DiagramResult } from './protocol'

/** One engine per installation. Mermaid's configuration and measurement DOM are
 * shared, so even independent fences must initialize and render in order. */
export function createRenderer() {
  let frame: HTMLIFrameElement | undefined
  let queue = Promise.resolve()
  let closed = false
  let cancel: (() => void) | undefined

  function reset() {
    frame?.remove()
    frame = undefined
    cancel?.()
  }

  // The only script allowed here is the pinned local bundle. No diagram text
  // enters srcdoc. The opaque origin has neither network nor parent DOM access.
  async function draw(request: DiagramRequest, signal: AbortSignal) {
    if (closed || signal.aborted) return null
    const script = frame ? null : await importChunk(MERMAID_CHUNK)
    if (closed || signal.aborted) return null
    return new Promise<DiagramResult | null>((resolve, reject) => {
      const { port1, port2 } = new MessageChannel()
      const timer = window.setTimeout(reset, 15000)
      const finish = (result: DiagramResult | null) => {
        clearTimeout(timer)
        cancel = undefined
        port1.close()
        resolve(result)
      }
      cancel = () => finish(null)
      port1.onmessage = ({ data }) => finish(data)
      port1.onmessageerror = reset
      const send = () => {
        if (!frame?.contentWindow || signal.aborted) return finish(null)
        // A sandbox without allow-same-origin has no addressable origin. The
        // reply is scoped to this task's private port, never a window event.
        frame.contentWindow.postMessage(request, '*', [port2])
      }
      if (frame) return send()
      if (typeof script !== 'string') {
        reject(new Error('Invalid Mermaid chunk'))
        reset()
        return
      }
      const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
      frame = document.createElement('iframe')
      frame.setAttribute('sandbox', 'allow-scripts')
      frame.setAttribute('aria-hidden', 'true')
      frame.tabIndex = -1
      frame.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;border:0;width:1024px;height:1px;inset:0'
      frame.addEventListener('load', send, { once: true })
      frame.addEventListener('error', reset, { once: true })
      frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'"><script nonce="${nonce}">${script.replace(/<\/script/gi, '<\\/script')}</script>`
      document.body.append(frame)
    })
  }

  return {
    render(request: DiagramRequest, signal: AbortSignal) {
      const task = queue.then(() => draw(request, signal))
      // D12: the fence reports its own failure; the next request can retry.
      queue = task.then(() => {}, () => reset())
      return task
    },
    dispose() {
      closed = true
      reset()
    },
  }
}
