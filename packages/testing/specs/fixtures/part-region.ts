import { partRegions } from '@dsh-claude-style/engine/parts-table'
import type { PartsVocabulary } from '@dsh-claude-style/engine/parts'

// The layout bundle's hash starts with `_`; the sidebar bundle's hash does not.
// Both follow the host's [hash]_[local] contract, alongside Vite's numbered form (D3).
export const localClassCases = [
  ['_wAPjW_frame', 'frame'],
  ['_wAPjW_sidebarCol', 'sidebarCol'],
  ['JmjxyG_newSession', 'newSession'],
  ['JmjxyG_newSessionContent', 'newSessionContent'],
  ['7x_title', 'title'],
  ['_frame_wAPjW_1', 'frame'],
  ['_sidebarCol_wAPjW_42', 'sidebarCol'],
  ['_title_7x_0', 'title'],
  ['_frame_wAPjW_extra', 'extra'],
  ['frame', null],
  ['_frame_wAPjW_1extra', null],
  ['_7frame_wAPjW_1', null],
  ['_wAPjW_', null],
  ['_wAPjW_frame-name', null],
] as const

/**
 * One region of the part tables, read the way a spec needs it: `box(local)`
 * builds the host's element for a local class name, `part(local)` is the part it
 * becomes, so no spec spells a host class name itself (D3).
 *
 * @param within - the selector the region is walked within.
 * @param vocabulary - the spec's own vocabulary, so the tables are read with it.
 */
export function partRegion(within: string, vocabulary: PartsVocabulary) {
  const found = partRegions(vocabulary).find(candidate => candidate.within === within || candidate.within.split(',').map(selector => selector.trim()).includes(within))
  if (found === undefined) throw new Error(`no part region walked within ${within}`)
  const table: Record<string, string> = { ...found.parts, ...found.rootParts }
  const known = (local: string) => {
    if (!(local in table)) throw new Error(`the region within ${within} names no class "${local}"`)
    return local
  }
  return {
    /** One host element of the region, carrying the class name and its children. */
    box(local: string, ...children: Node[]) {
      const element = document.createElement('div')
      element.className = `_ab_${known(local)}`
      element.append(...children)
      return element
    },
    /** The part name the region gives one of its local class names. */
    part: (local: string) => table[known(local)]!,
  }
}
