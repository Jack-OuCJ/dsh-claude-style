import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'processMotion',
  order: 203,
  contracts: ['chat.call-tool-attribute', 'chat.icon', 'chat.phase', 'chat.program-call', 'chat.row-variant', 'chat.shimmer', 'chat.think-running', 'fold.disclosure', 'fold.toggle', 'process.content'],
  ungated: '单列展开的过程行始终保留图标；只有图标动画跟随聊天动效和减弱动效设置',
  yieldsTo: 'dsh-chat-ux',
  stylesheets: [{ file: 'process-motion.css', rank: 173 }],
  cases: ['peer-chat-ux'],
  scenarios: ['processSummary', 'fileMerge'],
} satisfies FeatureManifest
