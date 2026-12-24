import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'sidebarStatus',
  order: 153,
  ungated: '侧栏原生状态显示在行首或行尾，状态本身仍由宿主管理',
  contracts: [
    'sidebar.keyboard-input', 'sidebar.native-sections', 'sidebar.section', 'sidebar.task-day', 'sidebar.workspace-header',
    'shell.sidebar-slot', 'shell.slot-item', 'shell.slot-error', 'shell.menu', 'shell.menu-popup', 'shell.menu-anchor-name', 'shell.menu-position-anchor',
    'session.row-key', 'session.phase', 'session.title-marquee', 'session.title-scrolled', 'session.title-clipped',
    'shell.sidebar-collapsed', 'sidebar.folded', 'session.schedule',
    'session.workspace-row', 'session.workspace-expanded', 'session.workspace-running', 'workspace.leading-outlet',
  ],
  stylesheets: [{ file: 'sidebar-status.css', rank: 117 }, { file: 'sidebar-layout.css', rank: 118 }],
  /**
   * The Motion tab's Ongoing conversations row chooses the look; where that
   * look stands belongs to the row it stands in, so this control sits in that
   * row's title line.
   */
  settingsRows: [{
    tab: 'motion',
    rank: 45,
    pref: 'ongoingIndicatorSide',
    parent: 'ongoingIndicator',
    placement: 'header',
    title: 'sideTitle',
    choiceLabels: { left: 'sideLeft', right: 'sideRight' },
  }],
  cases: [],
} satisfies FeatureManifest
