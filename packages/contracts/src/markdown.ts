/** DSH 0.4.0-alpha.1: chatDiagrams reads the session-scoped delegate (D3).
 * The host supplies the original code block as the slot's child. */
export const CHAT_FENCE_SLOT = 'conversation.chat.markdown.fence'

export interface ChatMarkdownFence<Child> {
  readonly lang: string
  readonly code: string
  readonly meta?: string | undefined
  readonly streaming: boolean
  readonly sessionId: string
  readonly children: Child
}

/** The on-demand renderer is separate from eager feature installation (D36). */
export const MERMAID_CHUNK = 'client.mermaid.js'
