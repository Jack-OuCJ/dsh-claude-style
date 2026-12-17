import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'chatSend',
  order: 230,
  load: 'deferred',
  reads: ['mascot'],
  contracts: ['chat.flow', 'chat.message-actions', 'chat.turn-attribute', 'chat.turn-tail', 'chat.user-kind', 'chat.user-row', 'composer.card', 'composer.echo', 'composer.input', 'composer.scroll', 'composer.trailing', 'conversation.session', 'conversation.session-attribute', 'shell.slot-anchor'],
  pref: 'chatSend',
  yieldsTo: 'dsh-chat-ux',
  stylesheets: [{ file: 'send-flight.css', rank: 200 }],
  // The sent message's entrance has its own switch on the Motion tab, with the
  // two entrances as the option under it (chat-send.settings.ts).
  settingsRows: [{
    tab: 'motion',
    rank: 25,
    pref: 'chatSend',
    title: 'messageEnterTitle',
  }, {
    // The option under that switch: it greys out and holds its samples still
    // while the entrance is off.
    tab: 'motion',
    rank: 26,
    pref: 'messageEnter',
    parent: 'chatSend',
    control: 'send-preview',
    stillWhenReduced: true,
  }],
  cases: ['chat-send'],
  scenarios: ['sendGlide', 'sendGlideGrow'],
} satisfies FeatureManifest
