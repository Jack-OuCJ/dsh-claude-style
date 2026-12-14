import { CHAT_STYLE_CLASSIC, CHAT_STYLE_DESKTOP, CHAT_STYLE_HOST } from '../../constants'
import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'settings',
  handle: 'settingsNav',
  order: 260,
  load: 'deferred',
  reads: ['quickProviders'],
  contracts: ['shell.dark-theme', 'shell.windows-titlebar'],
  ungated: '设置页本身，以及随它一起装上的主题翻转抑制',
  stylesheets: [
    { file: 'settings.css', rank: 310 },
    { file: 'settings-zoom.css', rank: 311 },
    { file: 'settings-cards.css', rank: 315 },
    { file: 'settings-brand-lockup.css', rank: 316 },
    { file: 'settings-brand.css', rank: 319 },
    { file: 'palette-schemes.css', rank: 321 },
    { file: 'palette-editor.css', rank: 322 },
    { file: 'brand-cards.css', rank: 323 },
    { file: 'typeface-cards.css', rank: 327 },
  ],
  settingsRows: [{
    tab: 'appearance',
    rank: 21,
    pref: 'chatStyle',
    title: 'chatStyleTitle',
    desc: 'chatStyleDesc',
    choiceLabels: {
      [CHAT_STYLE_DESKTOP]: 'chatStyleDesktop',
      [CHAT_STYLE_CLASSIC]: 'chatStyleClassic',
      [CHAT_STYLE_HOST]: 'chatStyleHost',
    },
  }],
  cases: ['settings', 'late-forms', 'host-palette', 'skin-center-handoff', 'skin-center-arrival'],
  scenarios: ['remoteSettings', 'chatTypography'],
} satisfies FeatureManifest
