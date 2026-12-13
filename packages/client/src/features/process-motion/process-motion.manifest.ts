import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'processMotion',
  order: 203,
  contracts: [
    'chat.call-tool-attribute', 'chat.flow', 'chat.flow-slot', 'chat.group-part', 'chat.group-part-reasoning', 'chat.icon',
    'chat.program-call', 'chat.recall-icon', 'chat.row-variant', 'chat.running', 'chat.running-holding', 'chat.shimmer', 'chat.turn-attribute',
    'chat.turn-error', 'chat.turn-tail', 'conversation.session', 'conversation.session-attribute', 'fold.disclosure', 'fold.toggle',
    'process.body', 'process.content', 'process.group',
  ],
  ungated: '单列展开的过程行始终保留图标；只有图标动画跟随聊天动效和减弱动效设置',
  yieldsTo: 'dsh-chat-ux',
  stylesheets: [{ file: 'process-motion.css', rank: 173 }],
  cases: ['peer-chat-ux'],
  scenarios: ['processSummary', 'fileMerge'],
} satisfies FeatureManifest
