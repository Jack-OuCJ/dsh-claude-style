import { fileName } from '../../shared/file-tool'
import { createFileRowSubscriptions, rowCarrier, rowContainer } from './file-row-merge'

/** The map keeps each full path's first position, including repeated reads or edits. */
export function fileLabels(paths: readonly string[]): Map<string, string> {
  const labels = new Map(paths.map(path => [path, fileName(path)]))
  for (;;) {
    const counts = new Map<string, number>()
    for (const label of labels.values()) counts.set(label, (counts.get(label) ?? 0) + 1)
    if (counts.size === labels.size) return labels
    for (const [path, label] of labels) {
      if (counts.get(label) === 1 || path === label) continue
      // Keep the original separator. A relative path may already be the whole
      // suffix of an absolute path, so only the latter grows in that case.
      const parent = path.slice(0, path.length - label.length - 1)
      labels.set(path, path.slice(parent.length - fileName(parent).length))
    }
  }
}

interface FileRunRow {
  element: HTMLElement
  callId: string
  path: string
  operation: 'read' | 'edit'
}

export function createFileRuns<T extends FileRunRow>() {
  type Entry = { row: T, parent: Element, carrier: Element, view: readonly T[] }
  // Row lifetime: each seat releases its entry on unmount; removing the last
  // entry also drops the carrier map and its parent.
  const rows = new Map<HTMLElement, Entry>()
  const lists = new Map<Element, Map<Element, Entry>>()
  const { notify, subscribe } = createFileRowSubscriptions()

  // The seat registers only successful reads and edits with a known path.
  // Every unregistered sibling breaks the run, including a pending call.
  function rebuild(parent: Element) {
    const list = lists.get(parent)
    if (!list) return false
    let changed = false
    let run: Entry[] = []
    function finish() {
      if (run.length === 0) return
      const before = run[0].view
      if (run.length !== before.length || run.some((entry, index) => entry.row !== before[index])) {
        const view = run.map(entry => entry.row)
        for (const entry of run) entry.view = view
        changed = true
      }
      run = []
    }
    for (const carrier of parent.children) {
      const entry = list.get(carrier)
      if (!entry || run[0]?.row.operation !== entry.row.operation) finish()
      if (entry) run.push(entry)
    }
    finish()
    return changed
  }

  function remove(entry: Entry) {
    const list = lists.get(entry.parent)!
    rows.delete(entry.row.element)
    list.delete(entry.carrier)
    if (list.size === 0) lists.delete(entry.parent)
  }

  function insert(entry: Entry) {
    const { row, parent, carrier } = entry
    const list = lists.get(parent) ?? new Map<Element, Entry>()
    // A replacement can mount before the previous carrier's cleanup.
    for (const held of list.values()) {
      if (held.carrier === carrier || (row.callId && held.row.callId === row.callId)) remove(held)
    }
    rows.set(row.element, entry)
    list.set(carrier, entry)
    lists.set(parent, list)
  }

  return {
    put(row: T) {
      const carrier = rowCarrier(row.element)
      const parent = carrier?.parentElement
      const previous = rows.get(row.element)
      if (previous) remove(previous)
      if (!carrier || !parent || !rowContainer(row.element)) {
        if (previous) {
          rebuild(previous.parent)
          notify()
        }
        return () => {}
      }
      const entry: Entry = { row, parent, carrier, view: previous?.row === row ? previous.view : [row] }
      insert(entry)
      if (previous && previous.parent !== parent) rebuild(previous.parent)
      rebuild(parent)
      notify()
      return () => {
        if (rows.get(row.element) !== entry) return
        remove(entry)
        rebuild(entry.parent)
        notify()
      }
    },
    /** A child-list change can move a barrier or a carrier without mounting a file row (D40). */
    refresh(parent: Node) {
      if (!(parent instanceof Element) || !lists.has(parent)) return
      const affected = new Set([parent])
      let changed = false
      for (const source of affected) {
        for (const entry of lists.get(source)?.values() ?? []) {
          const target = entry.carrier.parentElement
          if (target === source && entry.carrier.contains(entry.row.element)) continue
          remove(entry)
          changed = true
          if (!target || !rowContainer(entry.row.element) || !entry.carrier.contains(entry.row.element)) continue
          entry.parent = target
          insert(entry)
          affected.add(target)
        }
      }
      for (const list of affected) if (rebuild(list)) changed = true
      if (changed) notify()
    },
    subscribe,
    viewFor(element: HTMLElement | null): readonly T[] | null {
      return element === null ? null : rows.get(element)?.view ?? null
    },
  }
}
