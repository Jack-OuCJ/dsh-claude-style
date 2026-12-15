import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'chatHistory',
  order: 259,
  reads: ['chatFold'],
  ungated: '切换会话时，历史消息在阅读位置恢复后显示，与实时动效的设置无关',
  yieldsTo: 'dsh-chat-ux',
  contracts: ['session.row', 'session.row-key', 'shell.sidebar-slot', 'conversation.session', 'conversation.session-attribute', 'shell.phase', 'chat.flow', 'chat.user-row', 'chat.scroller', 'chat.following-tail', 'chat.following-tail-attribute', 'composer.input', 'composer.card', 'composer.trailing'],
  stylesheets: [{ file: 'chat-history.css', rank: 159 }],
  cases: [],
} satisfies FeatureManifest
