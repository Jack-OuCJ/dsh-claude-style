import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'chatDiagrams',
  order: 232,
  pref: 'chatDiagrams',
  contracts: ['shell.dark-theme', 'chat.answer-row', 'chat.think-row'],
  stylesheets: [{ file: 'chat-diagrams.css', rank: 156 }],
  settingsRows: [{
    tab: 'conversation',
    rank: 83,
    pref: 'chatDiagrams',
    title: 'diagramsTitle',
    desc: 'diagramsDesc',
  }],
  cases: ['settings', 'late-forms'],
  scenarios: ['chatDiagrams'],
} satisfies FeatureManifest
