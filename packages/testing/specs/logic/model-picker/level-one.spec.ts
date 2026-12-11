/**
 * What the model picker's first level carries: the five most recently used
 * models, most recent first, with the least recently used one evicted, then
 * the chosen quick providers. No provider holds a fixed place.
 *
 * @capability model-picker
 * @features model
 * @risk The first level keeps a provider the reader never chose, grows past five recent models, or loses a recent model while its provider is still loading.
 */
import { expect, test } from 'vitest'
import { levelOneSections, pruneRecentModels, rememberRecentModel, resolveRecentModels, RECENT_MODELS_MAX } from '@dsh-claude-style/client/pure'
import { ACCOUNT_MODEL_GROUP, OFFICIAL_MODEL_GROUP } from '@dsh-claude-style/contracts/services'
import type { HostModelGroup } from '@dsh-claude-style/contracts/services'

/** One provider group with the given id and as many models as asked for. */
function group(id: string, models = 1): HostModelGroup {
  return {
    id,
    name: id,
    models: Array.from({ length: models }, (_, index) => ({ id: `${id}-${index}`, name: `${id} ${index}` })),
  }
}

test('only the chosen quick providers are sections, in catalog order, and the official route leads nothing', () => {
  const groups = [group(ACCOUNT_MODEL_GROUP), group(OFFICIAL_MODEL_GROUP), group('zai'), group('ocg')]
  expect(levelOneSections(groups, ['ocg', 'zai']).map(one => one.id)).toEqual(['zai', 'ocg'])
  expect(levelOneSections(groups, [])).toEqual([])
})

test('a chosen provider with no models claims no section', () => {
  expect(levelOneSections([group('zai', 0)], ['zai'])).toEqual([])
})

test('a used model moves to the front and the least recently used one is evicted past the limit', () => {
  let recents: { provider: string, model: string }[] = []
  for (let i = 0; i < RECENT_MODELS_MAX; i++) recents = rememberRecentModel(recents, { provider: 'p', model: `m${i}` })
  expect(recents.map(r => r.model)).toEqual(['m4', 'm3', 'm2', 'm1', 'm0'])
  recents = rememberRecentModel(recents, { provider: 'p', model: 'm1' })
  expect(recents.map(r => r.model)).toEqual(['m1', 'm4', 'm3', 'm2', 'm0'])
  recents = rememberRecentModel(recents, { provider: 'p', model: 'm5' })
  expect(recents.map(r => r.model)).toEqual(['m5', 'm1', 'm4', 'm3', 'm2'])
})

test('the same model id under two providers counts as two models', () => {
  const recents = rememberRecentModel([{ provider: 'a', model: 'x' }], { provider: 'b', model: 'x' })
  expect(recents).toEqual([{ provider: 'b', model: 'x' }, { provider: 'a', model: 'x' }])
})

test('a model its provider no longer lists is dropped, while a provider not yet loaded keeps its entries', () => {
  const recents = [{ provider: 'zai', model: 'zai-0' }, { provider: 'zai', model: 'gone' }, { provider: 'ocg', model: 'ocg-0' }, { provider: 'late', model: 'late-0' }]
  const groups = [group('zai'), group('ocg', 0)]
  expect(pruneRecentModels(recents, groups)).toEqual([{ provider: 'zai', model: 'zai-0' }, { provider: 'ocg', model: 'ocg-0' }, { provider: 'late', model: 'late-0' }])
})

test('resolution names only the recent models the catalog carries, in recency order', () => {
  const groups = [group('zai', 2), group('ocg')]
  const resolved = resolveRecentModels([{ provider: 'ocg', model: 'ocg-0' }, { provider: 'late', model: 'x' }, { provider: 'zai', model: 'zai-1' }], groups)
  expect(resolved.map(one => `${one.group.id}/${one.model.id}`)).toEqual(['ocg/ocg-0', 'zai/zai-1'])
})
