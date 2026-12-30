/**
 * @capability model-picker
 * @features model
 * @risk Rapid presses lose tiers, a late result changes the wrong session, or a failed choice remains selected.
 */
import { afterEach, expect, test } from 'vitest'
import { createModelCatalog, createSpeedCycle } from '@dsh-claude-style/client/mechanisms'
import { MODEL_SPEED_PANE } from '@dsh-claude-style/contracts/services'
import { cleanups, createSlotHost, createSource, runCleanups } from '../../fixtures/slot-host'

afterEach(runCleanups)

const sol = { provider: 'openai-codex', model: 'gpt-6.2-sol', reasoningEffort: 'high' }
const astra = { ...sol, model: 'gpt-6.3-astra' }
const groups = [
  { id: sol.provider, models: [
    { id: sol.model, name: 'Sol', speeds: ['standard', 'fast', 'ultrafast'] },
    { id: astra.model, name: 'Astra', speeds: ['standard', 'fast'] },
  ] },
  { id: 'openai', models: [{ id: sol.model, name: 'Sol' }] },
]
type Selection = typeof sol & { speed?: string }
type Result = { ok: true } | { ok: false, error: { code: string, message: string } }

/** The session directory publishes pending synchronously; RPC and projection are separate host signals. */
function session(current = sol, speed = 'standard') {
  const modelSelection = createSource({ next: current, speed })
  const store = createSource({ current, groups, status: 'ready', pending: null as Selection | null })
  const requests: Array<{ selection: Selection, result: PromiseWithResolvers<Result> }> = []
  const directory = {
    store,
    select(selection: Selection) {
      const result = Promise.withResolvers<Result>()
      requests.push({ selection, result })
      store.set({ ...store.getSnapshot(), status: 'selecting', pending: selection })
      return result.promise
    },
  }
  return {
    directory, modelSelection, requests, selectable: true,
    async finish(index: number, outcome: Result = { ok: true }) {
      store.set({ ...store.getSnapshot(), pending: null, status: outcome.ok ? 'ready' : 'error' })
      requests[index].result.resolve(outcome)
      await requests[index].result.promise
    },
  }
}

function install(first: ReturnType<typeof session>, second = session()) {
  const host = createSlotHost('first')
  const sessions = new Map([['first', first], ['second', second]])
  const notices: string[] = []
  let locked = false
  const ctx = {
    ...host.ctx,
    get(name: string) {
      if (name === 'modelDirectories') return { directoryFor: (id: string) => sessions.get(id)?.directory }
      if (name === 'sessions') return { binding: (id: string) => !sessions.has(id) ? undefined : ({ session: {
        projections: { faceOf: (key: string) => key === 'modelSelection' ? sessions.get(id)?.modelSelection : undefined },
      } }) }
      return host.ctx.get(name)
    },
  }
  const pane = {
    options: { key: MODEL_SPEED_PANE }, locale: 'olumiModels',
    inject(id = '') {
      const owner = sessions.get(id)!
      return {
        hooks: { modelSpeedDirectory: owner.directory.store }, speedSelectable: owner.selectable,
        select: owner.directory.select, modelText: (key: string) => `model:${key}`,
      }
    },
  }
  const modelCatalog = createModelCatalog({ ctx })
  const cycle = createSpeedCycle({
    ctx, modelCatalog, paneEntry: key => key === MODEL_SPEED_PANE ? pane : undefined,
    schedule() {}, notice: message => notices.push(message), locked: () => locked,
  })
  cleanups.push(modelCatalog.reset, cycle.dispose)
  return { cycle, notices, sessions, show: host.setSessionId, lock() { locked = true } }
}

test('speed labels use the registered pane locale', () => {
  const { cycle } = install(session())
  cycle.read()
  expect(cycle.label('fast')).toBe('olumiModels:speed.fast')
  expect(cycle.label('ultrafast')).toBe('olumiModels:speed.ultrafast')
})

test('Sol advances on each press while only one selection can save at a time', async () => {
  const owner = session()
  const { cycle } = install(owner)
  expect(cycle.read()).toEqual({ speed: 'standard', next: 'fast', disabled: false })
  cycle.activate()
  expect(cycle.read()).toEqual({ speed: 'fast', next: 'ultrafast', disabled: false })
  cycle.activate()
  expect(cycle.read()).toEqual({ speed: 'ultrafast', next: 'standard', disabled: false })
  cycle.activate()
  expect(owner.requests.map(request => request.selection)).toEqual([{ ...sol, speed: 'fast' }])
  for (const [index, speed] of ['fast', 'ultrafast', 'standard'].entries()) {
    expect(owner.requests[index].selection).toEqual({ ...sol, speed })
    owner.modelSelection.set({ next: sol, speed })
    await owner.finish(index)
    expect(cycle.read()?.speed).toBe('standard')
  }
})

test('an unacknowledged projection cannot erase a success when the next save fails', async () => {
  const owner = session()
  const { cycle, notices } = install(owner)
  cycle.activate()
  cycle.activate()
  await owner.finish(0)
  await owner.finish(1, { ok: false, error: { code: 'model-selection/unsupported-speed', message: 'refused' } })
  expect(notices).toEqual(['olumiModels:error.speedUnsupported'])
  expect(cycle.read()).toEqual({ speed: 'fast', next: 'ultrafast', disabled: false })
  owner.modelSelection.set({ next: sol, speed: 'fast' })
  expect(cycle.read()?.speed).toBe('fast')
  owner.modelSelection.set({ next: sol, speed: 'standard' })
  expect(cycle.read()?.speed).toBe('standard')
})

test('a retained unsupported tier restarts at standard; a namesake without tiers has no action', () => {
  const owner = session(astra, 'ultrafast')
  const api = session({ ...sol, provider: 'openai' }, 'fast')
  const { cycle, show } = install(owner, api)
  expect(cycle.read()).toEqual({ speed: 'standard', next: 'fast', disabled: false })
  cycle.activate()
  expect(cycle.read()?.next).toBe('standard')
  show('second')
  expect(cycle.read()).toBeNull()
  cycle.activate()
  expect(api.requests).toHaveLength(0)
})

test('read-only sessions, the composer lock and a competing selection block activation', () => {
  const owner = session()
  const { cycle, lock } = install(owner)
  owner.selectable = false
  expect(cycle.read()).toBeNull()
  cycle.activate()
  owner.selectable = true
  const { store } = owner.directory
  const ready = store.getSnapshot()
  store.set({ ...ready, status: 'selecting', pending: { ...sol, speed: 'fast' } })
  expect(cycle.read()?.disabled).toBe(true)
  cycle.activate()
  store.set(ready)
  lock()
  expect(cycle.read()?.disabled).toBe(true)
  cycle.activate()
  expect(owner.requests).toHaveLength(0)
})

test('same-route defaults save in order across sessions without leaking an old refusal', async () => {
  const a = session()
  const b = session(sol, 'ultrafast')
  const { cycle, show, notices } = install(a, b)
  cycle.activate()
  cycle.activate()
  show('second')
  expect(cycle.read()?.speed).toBe('ultrafast')
  cycle.activate()
  await a.finish(0, { ok: false, error: { code: 'session/writer-held', message: 'busy' } })
  expect(a.requests[1].selection.speed).toBe('ultrafast')
  expect(b.requests).toHaveLength(0)
  expect(cycle.read()?.speed).toBe('standard')
  await a.finish(1)
  expect(b.requests[0].selection.speed).toBe('standard')
  await b.finish(0)
  expect(notices).toEqual([])
  expect(cycle.read()?.speed).toBe('standard')
  show('first')
  expect(cycle.read()?.speed).toBe('ultrafast')
})

test('a new directory for the same session cannot inherit an earlier queued selection', async () => {
  const owner = session()
  const { cycle, sessions, show } = install(owner)
  cycle.activate()
  cycle.activate()
  show('second')
  cycle.read()
  const replacement = session()
  sessions.set('first', replacement)
  await owner.finish(0)
  show('first')
  expect(cycle.read()?.speed).toBe('standard')
  expect(owner.requests).toHaveLength(1)
  expect(replacement.requests).toHaveLength(0)
})

test('a menu pick waits for all accepted presses without redirecting a later session', async () => {
  const owner = session()
  const { cycle, show } = install(owner)
  const picks: number[] = []
  cycle.read()
  cycle.activate()
  cycle.activate()
  const pick = () => { picks.push(owner.requests.length) }
  expect(cycle.deferPick(owner.directory, pick)).toBe(true)
  expect(cycle.read()?.disabled).toBe(true)
  await owner.finish(0)
  expect(picks).toEqual([])
  await owner.finish(1)
  expect(picks).toEqual([2])
  cycle.activate()
  expect(cycle.deferPick(owner.directory, pick)).toBe(true)
  show('second')
  await owner.finish(2)
  expect(picks).toEqual([2])
})

test('a model switch invalidates the old action before the next paint and before dequeue', async () => {
  const owner = session()
  const { cycle } = install(owner)
  cycle.read()
  cycle.activate()
  cycle.activate()
  const { store } = owner.directory
  store.set({ ...store.getSnapshot(), current: astra, status: 'ready', pending: null })
  owner.modelSelection.set({ next: astra, speed: 'standard' })
  cycle.activate()
  await owner.finish(0)
  expect(owner.requests).toHaveLength(1)
  expect(cycle.read()?.speed).toBe('standard')
})

test('saving the first tier can refresh the catalog before the queued press reaches the host', async () => {
  const owner = session()
  const { cycle } = install(owner)
  cycle.activate()
  cycle.activate()
  const { store } = owner.directory
  owner.modelSelection.set({ next: sol, speed: 'fast' })
  store.set({ ...store.getSnapshot(), pending: null, status: 'loading' })
  owner.requests[0].result.resolve({ ok: true })
  await owner.requests[0].result.promise
  expect(cycle.read()).toEqual({ speed: 'ultrafast', next: 'standard', disabled: false })
  expect(owner.requests[1].selection.speed).toBe('ultrafast')
  await owner.finish(1)
})

test('an effort change pauses accepted presses and keeps its new level on resume', async () => {
  const owner = session()
  const { cycle } = install(owner)
  cycle.activate()
  cycle.activate()
  const { store } = owner.directory
  const current = { ...sol, reasoningEffort: 'medium' }
  store.set({ ...store.getSnapshot(), pending: current })
  expect(cycle.read()?.disabled).toBe(true)
  owner.requests[0].result.resolve({ ok: true })
  await owner.requests[0].result.promise
  expect(owner.requests).toHaveLength(1)
  owner.modelSelection.set({ next: current, speed: 'fast' })
  store.set({ ...store.getSnapshot(), current, pending: null, status: 'ready' })
  await expect.poll(() => owner.requests.length).toBe(2)
  expect(owner.requests[1].selection).toEqual({ ...current, speed: 'ultrafast' })
  await owner.finish(1)
  expect(cycle.read()?.speed).toBe('ultrafast')
})

test.each([sol, astra])('a slow effort on Sol preserves both accepted presses before a later $model selection', async other => {
  const a = session()
  const b = session(other)
  const { cycle, show } = install(a, b)
  cycle.read()
  cycle.activate()
  cycle.activate()
  const medium = { ...sol, reasoningEffort: 'medium' }
  a.directory.select(medium)
  show('second')
  cycle.read()
  cycle.activate()
  a.requests[0].result.resolve({ ok: true })
  await a.requests[0].result.promise
  a.modelSelection.set({ next: medium, speed: 'fast' })
  const store = a.directory.store
  store.set({ ...store.getSnapshot(), current: medium })
  await a.finish(1)
  await expect.poll(() => a.requests.length).toBe(3)
  expect(a.requests[2].selection).toEqual({ ...medium, speed: 'ultrafast' })
  expect(b.requests).toHaveLength(0)
  await a.finish(2)
  expect(b.requests[0].selection).toEqual({ ...other, speed: 'fast' })
  await b.finish(0)
  expect(cycle.read()?.speed).toBe('fast')
  show('first')
  expect(cycle.read()?.speed).toBe('ultrafast')
})

test.each(['released', 'recreated', 'rejected', 'already queued'])('a %s effort wait cannot strand the next session', async mode => {
  const a = session()
  const b = session(sol, 'fast')
  const { cycle, sessions, show } = install(a, b)
  cycle.read()
  cycle.activate()
  cycle.activate()
  const selection = { ...sol, reasoningEffort: 'medium' }
  const effort = a.directory.select(selection)
  cycle.trackEffort(selection, effort)
  const pressInB = () => {
    show('second')
    expect(cycle.read()?.speed).toBe('fast')
    cycle.activate()
  }
  if (mode === 'already queued') {
    pressInB()
    sessions.delete('first')
  }
  a.requests[0].result.resolve({ ok: true })
  await a.requests[0].result.promise
  expect(a.requests).toHaveLength(2)
  if (mode === 'released') sessions.delete('first')
  if (mode === 'recreated') sessions.set('first', session())
  if (mode === 'rejected') {
    a.requests[1].result.reject(new Error('disconnected'))
    await expect(effort).rejects.toThrow('disconnected')
  }
  if (mode !== 'already queued') pressInB()
  expect(b.requests.map(item => item.selection.speed)).toEqual(['ultrafast'])
  await b.finish(0)
  // A late notification cannot submit A's superseded default after B's newer choice.
  if (mode !== 'rejected') await a.finish(1)
  expect(a.requests).toHaveLength(2)
  expect(cycle.read()?.speed).toBe('ultrafast')
})

test('a rejected RPC leaves its own pending token retryable but a replacement token locks it', async () => {
  const owner = session()
  const { cycle, notices } = install(owner)
  cycle.activate()
  const { result, selection } = owner.requests[0]
  result.reject(new Error('disconnected'))
  await expect(result.promise).rejects.toThrow('disconnected')
  expect(notices).toEqual(['model:error.action'])
  expect(cycle.read()).toEqual({ speed: 'standard', next: 'fast', disabled: false })
  const { store } = owner.directory
  store.set({ ...store.getSnapshot(), pending: { ...selection } })
  expect(cycle.read()?.disabled).toBe(true)
})

test('disposal drops queued changes and late notices', async () => {
  const owner = session()
  const { cycle, notices } = install(owner)
  cycle.activate()
  cycle.activate()
  cycle.dispose()
  await owner.finish(0, { ok: false, error: { code: 'session/writer-held', message: 'busy' } })
  expect(owner.requests).toHaveLength(1)
  expect(notices).toEqual([])
  expect(cycle.read()).toBeNull()
})
