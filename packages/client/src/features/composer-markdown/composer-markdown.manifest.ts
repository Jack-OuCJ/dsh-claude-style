import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'composerMarkdown',
  order: 22,
  // KaTeX and the Markdown parser ride this feature's own chunk: the draft is
  // plain text until it arrives (D76).
  load: 'deferred',
  contracts: ['composer.card', 'composer.input', 'composer.scroll', 'composer.composing', 'composer.line-text', 'composer.text-ref', 'chat.math'],
  pref: 'composerMarkdown',
  stylesheets: [{ file: 'composer-markdown.css', rank: 103 }],
  settingsRows: [{
    tab: 'composer',
    rank: 15,
    pref: 'composerMarkdown',
    title: 'composerMarkdownTitle',
    desc: 'composerMarkdownDesc',
  }],
  cases: ['composer', 'late-forms', 'settings'],
  scenarios: ['composerLive'],
} satisfies FeatureManifest
