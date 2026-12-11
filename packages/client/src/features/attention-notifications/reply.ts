import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { readSessionHistoryPage } from '@dsh-claude-style/engine/host'
import type { HostContext } from '@dsh-claude-style/engine/host'

const replyLimit = 160
const graphemes = new Intl.Segmenter()

function replyPreview(markdown: string): string {
  const html = marked.parse(markdown, { async: false })
  const text = DOMPurify.sanitize(html, { ALLOWED_TAGS: [], RETURN_DOM_FRAGMENT: true }).textContent ?? ''
  const plain = text.replace(/\s+/g, ' ').trim()
  let count = 0
  let end = 0
  for (const { index } of graphemes.segment(plain)) {
    if (count++ === replyLimit) return `${plain.slice(0, end).trimEnd()}…`
    end = index
  }
  return plain
}

function messagePreview(message: unknown): string | undefined {
  if (typeof message !== 'object' || message === null || !('content' in message) || !Array.isArray(message.content)) return
  const text: string[] = []
  for (const block of message.content as readonly unknown[]) {
    if (typeof block === 'object' && block !== null && 'type' in block && block.type === 'text' && 'text' in block && typeof block.text === 'string') {
      text.push(block.text)
    }
  }
  return replyPreview(text.join('\n\n')) || undefined
}

/** Read only the latest turn, even when its last assistant steps contain no text. */
export async function readNotificationReply(ctx: HostContext, sessionId: string, signal: AbortSignal): Promise<string | undefined> {
  let beforeSeq: number | undefined
  let turn: number | undefined
  while (!signal.aborted) {
    const page = await readSessionHistoryPage(ctx, sessionId, signal, beforeSeq)
    if (page === null || signal.aborted) return
    for (let i = page.records.length - 1; i >= 0; i--) {
      const entry = page.records[i]
      if (entry.type !== 'event') continue
      const { type, data } = entry.event
      // A newer, open turn must not make the previous answer look like its own.
      if (type === 'turn/start') return
      if (typeof data !== 'object' || data === null || !('turn' in data) || typeof data.turn !== 'number') continue
      if (type === 'turn/end') {
        if (turn !== undefined) return
        turn = data.turn
      } else if (type === 'assistant/message' && data.turn === turn && 'message' in data) {
        const preview = messagePreview(data.message)
        if (preview !== undefined) return preview
      }
    }
    const first = page.records[0]?.event.seq
    if (!page.hasMore || first === undefined || !Number.isSafeInteger(first) || first <= 0 || (beforeSeq !== undefined && first >= beforeSeq)) return
    beforeSeq = first
  }
}
