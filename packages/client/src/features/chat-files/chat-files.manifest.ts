import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'chatFiles',
  order: 220,
  contracts: ['chat.call', 'chat.current-subcall', 'chat.diff', 'chat.diff-banner', 'chat.diff-parts', 'chat.flow-block', 'chat.think-running', 'fold.toggle', 'process.content'],
  ungated: 'Column rows follow processRows; the flat file seats follow chatAnimations (D76).',
  yieldsTo: 'dsh-chat-ux',
  stylesheets: [{ file: 'chat-files.css', rank: 190 }, { file: 'file-run.css', rank: 191 }],
  cases: ['chat-files', 'peer-chat-ux'],
  scenarios: ['fileMerge', 'fileRuns'],
} satisfies FeatureManifest
