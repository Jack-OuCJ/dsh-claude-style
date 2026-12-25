import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'chatFollow',
  order: 190,
  // The send feature's entrance state lets the stream slide carry the tail
  // growth of the reader's own message (chat-follow.ts's submissionEntering).
  reads: ['chatFold', 'chatSend'],
  contracts: ['composer.card', 'composer.input', 'composer.stack', 'composer.trailing', 'conversation.session', 'conversation.session-attribute', 'shell.phase', 'chat.flow', 'chat.following-tail', 'chat.phase', 'chat.running', 'chat.scroller', 'chat.shimmer', 'chat.streaming', 'chat.think-row', 'chat.think-running', 'chat.context-kind', 'chat.user-row', 'chat.turn-process-kind', 'chat.turn-tail', 'process.group', 'process.activity', 'fold.disclosure', 'fold.disclosure-header', 'fold.expanded', 'process.body', 'process.content', 'process.expanded-mode'],
  pref: 'chatAnimations',
  yieldsTo: 'dsh-chat-ux',
  stylesheets: [{ file: 'chat-follow.css', rank: 160 }],
  settingsRows: [{
    // The Motion tab's own row: what is left of the chat-area switch after the
    // waiting line and the sent message's entrance took switches of their own.
    tab: 'motion',
    rank: 10,
    pref: 'chatAnimations',
    title: 'chatAnimationsTitle',
  }],
  cases: ['chat-follow'],
  scenarios: ['readerScroll', 'returnTail', 'scroll', 'doorPin', 'sendGlide', 'sendGlideGrow', 'sendGlideOff'],
} satisfies FeatureManifest
