import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'turnFiles',
  order: 221,
  contracts: [
    'chat.turn-tail', 'turn.changes', 'turn.single', 'turn.change-header', 'turn.change-row', 'turn.path', 'turn.preview', 'turn.toggle',
    'turn.section', 'turn.deliveries', 'turn.file', 'turn.description', 'turn.open', 'turn.more', 'turn.application', 'turn.file-attributes', 'turn.file-error',
  ],
  ungated: 'Completed file summaries share the theme lifecycle (D76).',
  yieldsTo: 'dsh-chat-ux',
  stylesheets: [{ file: 'turn-files.css', rank: 192 }],
  cases: ['peer-chat-ux'],
  scenarios: ['turnFiles'],
} satisfies FeatureManifest
