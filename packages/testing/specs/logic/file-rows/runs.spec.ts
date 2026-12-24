/**
 * @capability file-rows
 * @features chat-files
 * @risk A summary hides an intervening tool or a failure, counts a streamed result twice, or loses one of two edits with the same file name.
 */
import { expect, test } from 'vitest'
import { chatFileAppliedHunks, chatFileRowModel, createFileRuns, fileLabels, patchFiles } from '@dsh-claude-style/client/pure'
import { CHAT_CALL_SELECTOR, FLOW_BLOCK_SELECTOR, PROCESS_CONTENT_SELECTOR, THINK_ROW_SELECTOR } from '@dsh-claude-style/contracts/dom'
import { attach, hostElement } from '../../fixtures/host-markup'

function hostCall(parent: Element, callId: string) {
  const block = attach(parent, FLOW_BLOCK_SELECTOR, callId)
  return attach(block, CHAT_CALL_SELECTOR, callId).appendChild(document.createElement('div'))
}

function call(parent: Element, callId: string, path: string, operation: 'read' | 'edit' = 'read') {
  return { element: hostCall(parent, callId), callId, path, operation, output: `result ${callId}` }
}

test('a patch keeps the recorded targets even when a creation or removal has no hunks', () => {
  const change = { path: '/changed', oldText: 'old', newText: 'new' }
  const output = 'Success. Updated the following files:\nA /new file\nM /changed\nD /gone'
  expect(patchFiles(output, [change])).toEqual([
    { path: '/new file', diffs: null, deleted: false },
    { path: '/changed', diffs: [change], deleted: false },
    { path: '/gone', diffs: null, deleted: true },
  ])
  expect(patchFiles('Success. Updated the following files:\nA /new file', null)[0].diffs).toBeNull()
  expect(patchFiles('unconfirmed\nA /other', null)).toEqual([])
})

test('a moved file keeps a link only on the reported destination', () => {
  const source = { path: '/old', oldText: 'source', newText: '' }
  expect(patchFiles('Success. Updated the following files:\nM /new', [source])).toEqual([
    { path: '/new', diffs: null, deleted: false },
    { path: '/old', diffs: [source], deleted: true },
  ])
})

test('a stopped patch with a recorded change keeps the error and original diagnostic', () => {
  const meta = { stopped: true, diffs: [{ path: '/changed', oldText: 'old', newText: 'new' }] }
  const text = 'Patch stopped after 1 of 2 operations.\nFailed: missing target'
  const row = chatFileRowModel('apply_patch', { kind: 'tool-result', meta, content: [{ type: 'text', text }] }, null, undefined, undefined)
  expect(row.state).toBe('error')
  expect(row.output).toBe(text)
  expect(chatFileAppliedHunks(meta)).toEqual(meta.diffs)
})

test('missing before text cannot establish an insertion; an explicit null can', () => {
  const change = { path: 'app.ts', newText: 'replacement' }
  expect(chatFileAppliedHunks({ diffs: [change] })).toBeNull()
  const created = { ...change, oldText: null }
  expect(chatFileAppliedHunks({ diffs: [created] })).toEqual([created])
  expect(chatFileAppliedHunks(undefined)).toBeNull()
  expect(chatFileAppliedHunks({ diffs: [] })).toBe('empty')
})

test('two reads, an edit and one more read keep all four results in three runs in host order', () => {
  const layer = hostElement(PROCESS_CONTENT_SELECTOR)
  const runs = createFileRuns<ReturnType<typeof call>>()
  const first = call(layer, '1', 'a.ts')
  const second = call(layer, '2', 'b.ts')
  const edit = call(layer, '3', 'a.ts', 'edit')
  const last = call(layer, '4', 'c.ts')
  for (const row of [last, second, first, edit]) runs.put(row)
  const reads = runs.viewFor(first.element)
  expect(reads).toEqual([first, second])
  expect(runs.viewFor(second.element)).toBe(reads)
  expect(runs.viewFor(edit.element)).toEqual([edit])
  expect(runs.viewFor(last.element)).toEqual([last])
  expect(runs.viewFor(null)).toBeNull()
  expect(runs.viewFor(layer)).toBeNull()
})

test('only settled successes with a path join adjacent edits, even if every edit targets one file', () => {
  const layer = hostElement(PROCESS_CONTENT_SELECTOR)
  const runs = createFileRuns()
  const first = call(layer, '1', 'a.ts', 'edit')
  const second = call(layer, '2', 'a.ts', 'edit')
  runs.put(first)
  runs.put(second)
  expect(runs.viewFor(second.element)).toEqual([first, second])
  // The seat leaves these host rows in place without registering a result.
  for (const id of ['preparing', 'running', 'error', 'stopped', 'missing-path']) {
    const barrier = hostCall(layer, id)
    const next = call(layer, `after-${id}`, 'a.ts', 'edit')
    runs.put(next)
    expect(runs.viewFor(barrier)).toBeNull()
    expect(runs.viewFor(next.element)).toEqual([next])
  }
})

test('a pending host row joins its neighbours only when its result arrives, then leaves on cleanup', () => {
  const layer = hostElement(PROCESS_CONTENT_SELECTOR)
  const runs = createFileRuns()
  const first = call(layer, '1', 'a.ts')
  const element = hostCall(layer, '2')
  const last = call(layer, '3', 'b.ts')
  runs.put(first)
  runs.put(last)
  expect(runs.viewFor(first.element)).toEqual([first])
  expect(runs.viewFor(element)).toBeNull()
  const settled = { element, callId: '2', path: 'a.ts', operation: 'read' as const }
  const release = runs.put(settled)
  expect(runs.viewFor(last.element)).toEqual([first, settled, last])
  release()
  expect(runs.viewFor(first.element)).toEqual([first])
  expect(runs.viewFor(last.element)).toEqual([last])
})

test('a result can replace an earlier registration on a new carrier; only its latest owner can remove it', () => {
  const layer = hostElement(PROCESS_CONTENT_SELECTOR)
  const runs = createFileRuns<ReturnType<typeof call>>()
  const original = call(layer, 'a', 'a.ts')
  const releaseOriginal = runs.put(original)
  const replacement = call(layer, 'a', 'a.ts')
  const releaseReplacement = runs.put(replacement)
  const latest = { ...replacement, output: 'complete' }
  const releaseLatest = runs.put(latest)
  const next = call(layer, 'b', 'a.ts')
  runs.put(next)
  expect(runs.viewFor(original.element)).toBeNull()
  releaseOriginal()
  releaseReplacement()
  expect(runs.viewFor(replacement.element)).toEqual([latest, next])
  releaseLatest()
  expect(runs.viewFor(replacement.element)).toBeNull()
  expect(runs.viewFor(next.element)).toEqual([next])
})

test('subscribers see new host order and intervening rows, with stable snapshots for unchanged runs', () => {
  const layer = hostElement(PROCESS_CONTENT_SELECTOR)
  const runs = createFileRuns()
  const edit = call(layer, '1', 'a.ts', 'edit')
  const first = call(layer, '2', 'a.ts')
  const last = call(layer, '3', 'b.ts')
  const lastBlock = layer.lastElementChild!
  runs.put(edit)
  const stable = runs.viewFor(edit.element)
  runs.put(first)
  const seen: string[][] = []
  const stop = runs.subscribe(() => {
    seen.push(runs.viewFor(first.element)?.map(row => row.callId) ?? [])
  })
  const release = runs.put(last)
  const reads = runs.viewFor(last.element)
  runs.refresh(layer)
  expect(runs.viewFor(last.element)).toBe(reads)
  for (const barrier of [hostElement(THINK_ROW_SELECTOR), hostElement(CHAT_CALL_SELECTOR, 'plan')]) {
    lastBlock.before(barrier)
    runs.refresh(layer)
    expect(runs.viewFor(last.element)).toEqual([last])
    barrier.remove()
    runs.refresh(layer)
  }
  layer.firstElementChild!.after(lastBlock)
  runs.refresh(layer)
  expect(runs.viewFor(edit.element)).toBe(stable)
  release()
  stop()
  runs.put(last)
  expect(seen).toEqual([['2', '3'], ['2'], ['2', '3'], ['2'], ['2', '3'], ['3', '2'], ['2']])
})

test('moving a call to another list splits the run and a detached carrier leaves no old result', () => {
  const layer = hostElement(PROCESS_CONTENT_SELECTOR)
  const runs = createFileRuns()
  const first = call(layer, '1', 'a.ts')
  const moved = call(layer, '2', 'b.ts')
  const block = layer.lastElementChild!
  const other = call(hostElement(PROCESS_CONTENT_SELECTOR), '1', 'a.ts')
  for (const row of [first, moved, other]) runs.put(row)
  expect(runs.viewFor(first.element)).toEqual([first, moved])
  expect(runs.viewFor(other.element)).toEqual([other])
  const nested = layer.appendChild(document.createElement('div'))
  nested.append(block)
  runs.refresh(layer)
  expect(runs.viewFor(first.element)).toEqual([first])
  expect(runs.viewFor(moved.element)).toEqual([moved])
  const sibling = call(nested, '3', 'b.ts')
  runs.put(sibling)
  expect(runs.viewFor(moved.element)).toEqual([moved, sibling])
  block.remove()
  runs.refresh(nested)
  expect(runs.viewFor(moved.element)).toBeNull()
  expect(runs.viewFor(sibling.element)).toEqual([sibling])
})

test('file labels keep first occurrence order and expand only colliding suffixes, up to the full path', () => {
  const paths = ['app.js', '/repo/a/src/app.js', 'b/src/app.js', 'lib/app.js', 'app.js', 'C:\\work\\note.md', 'C:\\work\\note.md']
  expect([...fileLabels(paths)]).toEqual([
    ['app.js', 'app.js'],
    ['/repo/a/src/app.js', 'a/src/app.js'],
    ['b/src/app.js', 'b/src/app.js'],
    ['lib/app.js', 'lib/app.js'],
    ['C:\\work\\note.md', 'note.md'],
  ])
  expect([...fileLabels(['src/a', '/src/a', 'win\\a']).values()]).toEqual(['src/a', '/src/a', 'win\\a'])
})
