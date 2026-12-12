import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'activeShelf',
  order: 264,
  contracts: ['sidebar.native-sections'],
  ungated: '旧版宿主用工作区标题右侧的铃铛切换日期视图；有原生侧栏栏目时不添加铃铛',
  stylesheets: [{ file: 'active-shelf.css', rank: 132 }],
  cases: [],
} satisfies FeatureManifest
