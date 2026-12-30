import type { HostModelEntry, HostModelGroup } from '@dsh-claude-style/contracts/services'

/** How many recently used models the picker's first level keeps. */
export const RECENT_MODELS_MAX = 5

/** One recently used model: the provider group that served it and its model id. */
export interface RecentModel {
  provider: string
  model: string
}

export function sameModel(a: RecentModel, b: RecentModel): boolean {
  return a.provider === b.provider && a.model === b.model
}

/**
 * The provider groups the model picker's first level carries below the recent
 * models: the quick providers the settings page stored, in catalog order. No
 * provider holds a fixed place; a provider nobody chose is reached through
 * More models.
 *
 * @param groups - the catalog's provider groups, in catalog order.
 * @param chosen - the quick-provider ids the settings page stored.
 */
export function levelOneSections(groups: HostModelGroup[], chosen: readonly string[]): HostModelGroup[] {
  const sections: HostModelGroup[] = []
  for (let g = 0; g < groups.length; g++) {
    if (groups[g].models.length === 0 || !chosen.includes(groups[g].id)) continue
    sections.push(groups[g])
  }
  return sections
}

/**
 * The list after one model was used: that model moves to the front, and the
 * least recently used entry beyond `max` is evicted.
 */
export function rememberRecentModel(recents: readonly RecentModel[], used: RecentModel, max = RECENT_MODELS_MAX): RecentModel[] {
  const next: RecentModel[] = [used]
  for (let r = 0; r < recents.length && next.length < max; r++) {
    if (sameModel(recents[r], used)) continue
    next.push(recents[r])
  }
  return next
}

/**
 * The list without the models their provider no longer offers. A provider
 * missing from the catalog, or one that answered with no models yet, says
 * nothing about its models, so their entries stay until it lists them again.
 */
export function pruneRecentModels(recents: readonly RecentModel[], groups: HostModelGroup[]): RecentModel[] {
  return recents.filter((recent) => {
    const group = findGroup(groups, recent.provider)
    if (group === null || group.models.length === 0) return true
    return findModel(group, recent.model) !== null
  })
}

/** The recent models the catalog can name, most recent first. */
export function resolveRecentModels(recents: readonly RecentModel[], groups: HostModelGroup[]): { group: HostModelGroup, model: HostModelEntry }[] {
  const out: { group: HostModelGroup, model: HostModelEntry }[] = []
  for (let r = 0; r < recents.length; r++) {
    const group = findGroup(groups, recents[r].provider)
    if (group === null) continue
    const model = findModel(group, recents[r].model)
    if (model !== null) out.push({ group, model })
  }
  return out
}

function findGroup(groups: HostModelGroup[], id: string): HostModelGroup | null {
  for (let g = 0; g < groups.length; g++) if (groups[g].id === id) return groups[g]
  return null
}

function findModel(group: HostModelGroup, id: string): HostModelEntry | null {
  for (let m = 0; m < group.models.length; m++) if (group.models[m].id === id) return group.models[m]
  return null
}
