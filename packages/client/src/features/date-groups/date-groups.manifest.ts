import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'dateGroups',
  // 排在「正在运行的会话在前」之后：同一个列表，先把在跑的抬到本段开头，再交给日期分段。
  order: 266,
  contracts: ['session.row', 'session.row-key', 'sidebar.native-sections'],
  ungated: '日期覆盖仅由旧版宿主的铃铛临时启用；有原生侧栏栏目时保留宿主的日期分段',
  stylesheets: [{ file: 'date-groups.css', rank: 134 }],
  cases: [],
} satisfies FeatureManifest
