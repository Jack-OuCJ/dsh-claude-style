import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PACKAGE_NAME } from '@dsh-claude-style/contracts/package'
import { PREFS } from '@dsh-claude-style/contracts/prefs'
import { readField, type DshContext, type HostConfigSource } from '@dsh-claude-style/engine/node/dsh'
import { packageRoot } from './paths.js'

const summary = {
  name: 'claude-style-diagram',
  description: 'Use by default for UI layout diagrams and wireframes in chat, including sketches you add to an explanation. Draw or revise Mermaid architecture diagrams, flowcharts and sequence diagrams, including walkthroughs. Skip text-only and table-only requests.',
  invocation: { modelInvocable: true, userInvocable: true },
  source: 'bundled',
  provider: PACKAGE_NAME,
} as const

/** DSH caches skill catalogs across sessions; a volatile edit keeps the plugin mounted (D73). */
export function registerDiagramSkill(ctx: DshContext, config: HostConfigSource) {
  function enabled() {
    const value = readField(ctx, config, 'chatDiagrams')
    return typeof value === 'boolean' ? value : PREFS.chatDiagrams.default
  }

  let invalidate: (() => void) | undefined
  let visible = enabled()
  ctx.on?.('loader/volatile-update', () => {
    const next = enabled()
    if (next === visible) return
    visible = next
    invalidate?.()
  })

  // The injected scope owns the provider. Its lifetime can be shorter than the loader listener's (D12).
  ctx.inject?.(['skills'], scope => {
    scope.skills?.registerProvider?.(control => {
      invalidate = control.invalidate
      control.signal.addEventListener('abort', () => {
        if (invalidate === control.invalidate) invalidate = undefined
      }, { once: true })
      const path = join(packageRoot(), 'packages/host/data/skills', summary.name, 'SKILL.md')
      return {
        name: summary.provider,
        // DSH's BUNDLED_SKILL_RANK keeps user and project skills ahead of bundled ones.
        async list() { return enabled() ? [{ ...summary, rank: 600, locator: path }] : [] },
        async get(_candidate, { signal }) {
          if (!enabled()) return undefined
          const content = await readFile(path, { encoding: 'utf8', signal })
          return enabled() && !control.signal.aborted ? { ...summary, content } : undefined
        },
      }
    })
  })
}
