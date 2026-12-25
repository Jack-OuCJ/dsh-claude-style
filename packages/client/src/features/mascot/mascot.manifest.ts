import { MASCOTS, MASCOT_OFF } from '../../constants'
import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'mascot',
  order: 40,
  load: 'deferred',
  reads: ['composer', 'contextStats', 'model'],
  contracts: ['chat.think-running', 'composer.fallback-panel', 'composer.seat', 'composer.stack', 'conversation.session', 'conversation.session-attribute'],
  pref: 'mascot',
  prefValues: MASCOTS.filter(value => value !== MASCOT_OFF),
  stylesheets: [
    { file: 'mascot-frame.css', rank: 345 },
    { file: 'mascot-preview.css', rank: 346 },
    { file: 'pack.css', rank: 347 },
    { file: 'workshop.css', rank: 348 },
    { file: 'studio.css', rank: 349 },
    { file: 'crab.css', rank: 350 },
    { file: 'whale.css', rank: 360 },
    { file: 'whale-girl.css', rank: 365 },
    { file: 'claude-girl.css', rank: 366 },
    { file: 'mascot-bubble.css', rank: 367 },
  ],
  settingsRows: [{
    tab: 'appearance',
    rank: 30,
    pref: 'mascot',
    title: 'mascotTitle',
    desc: 'mascotDesc',
    asideControl: 'mascot-toggle',
    control: 'mascot-picker',
  }, {
    // It belongs to the mascot switch above it.
    tab: 'appearance',
    rank: 40,
    pref: 'mascotScope',
    parent: 'mascot',
    title: 'mascotScopeTitle',
    choiceLabels: { home: 'mascotScopeHome', all: 'mascotScopeAll' },
  }],
  cases: ['crab-states', 'deepy', 'whalegirl', 'hero', 'studio'],
  scenarios: ['mascotPreview'],
} satisfies FeatureManifest
