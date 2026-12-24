import * as React from 'react'
import { DisclosureRow, IconBrowseOutlineRegular, IconEditOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostText } from '@dsh-claude-style/engine/host'
import { hostChatSeat } from '../../core/i18n'
import { sessionStatsDuration } from '../../shared/stats-format'
import { copy } from './copy'
import { fileLabels } from './file-runs'
import { CHAT_FILE_ADD_CLASS, CHAT_FILE_DEL_CLASS, CHAT_FILE_LEADING_CLASS, CHAT_FILE_ROW_LINE_CLASS, chatFileOperationTitle } from './file-row-model'

import type { fileLinkProps } from './file-link'
import { markFragmentLines } from './fragment-lines'

const h = React.createElement
interface Totals { added: number, removed: number }
export interface FileCall {
  element: HTMLElement
  callId: string
  operation: 'read' | 'edit'
  path: string
  entries: FileEntry[]
}

interface FileEntry {
  callId: string
  path: string
  duration: number | null
  totals: Totals | null
  details: () => React.ReactNode
  linkProps: ReturnType<typeof fileLinkProps> | null
}

function counts(calls: readonly FileEntry[]) {
  let sum: Totals | null = null
  for (const { totals } of calls) {
    if (!totals) continue
    sum ??= { added: 0, removed: 0 }
    sum.added += totals.added
    sum.removed += totals.removed
  }
  return sum && h('span', { className: 'dsh-claude-run-counts' },
    h('span', { className: CHAT_FILE_ADD_CLASS }, '+' + sum.added),
    h('span', { className: CHAT_FILE_DEL_CLASS }, '−' + sum.removed))
}

function Detail({ call }: { call: FileEntry }) {
  const root = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    if (root.current && call.totals) return markFragmentLines(root.current)
  }, [call])
  const chat = hostChatSeat()
  const ms = call.duration
  const duration = ms === null ? null : ms < 1000 || !chat ? `${ms} ms` : sessionStatsDuration(ms, chat)
  return h('div', { ref: root, className: 'dsh-claude-run-detail' },
    h('div', { className: 'dsh-claude-run-meta' },
      call.linkProps ? h('button', { type: 'button', ...call.linkProps }, call.path) : h('span', null, call.path),
      h('span', null, [call.totals && copy('fileRunLines'), duration].filter(Boolean).join(' · '))),
    call.details())
}

/** A reader looking at a single result keeps it open when the next read lands. */
function ReadEntry({ call, label, single }: { call: FileEntry, label: string, single: boolean }) {
  const [open, setOpen] = React.useState(single)
  return h('div', null,
    !single && h('button', {
      className: 'dsh-claude-run-read', type: 'button', title: call.path,
      'aria-expanded': open, onClick: () => setOpen(!open),
    }, label),
    (single || open) && h(Detail, { call }))
}

interface RunProps {
  calls: readonly FileCall[]
  expanded: boolean
  toggle: () => void
  t: HostText
}

/** Selection belongs to the first call's seat, outside its collapsible body (D91). */
export function FileRun({ calls, expanded, toggle, t }: RunProps) {
  const first = calls[0]
  const read = first.operation === 'read'
  const [selected, select] = React.useState(first.path)
  const id = React.useId()
  const entries = React.useMemo(() => calls.flatMap(call => call.entries), [calls])
  const labels = React.useMemo(() => fileLabels(entries.map(entry => entry.path)), [entries])
  const tabsRef = React.useRef<(HTMLButtonElement | null)[]>([])
  const paths = [...labels.keys()]
  const multiple = paths.length > 1
  const title = multiple ? copy(read ? 'fileRunReads' : 'fileRunEdits', { count: paths.length }) : t(chatFileOperationTitle(first.operation))
  const active = labels.has(selected) ? selected : first.path
  const tabId = (index: number) => `${id}-file-${index}`
  const tabs = () => h('div', { className: 'dsh-claude-run-tabs', role: 'tablist', 'aria-label': copy('fileRunTabs') },
    paths.map((path, index) => h('button', {
      key: path, id: tabId(index), role: 'tab', type: 'button', title: path,
      'aria-selected': path === active, 'aria-controls': id, tabIndex: path === active ? 0 : -1,
      ref: (button: HTMLButtonElement | null) => { tabsRef.current[index] = button },
      onClick: () => select(path),
      onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
        const last = paths.length - 1
        const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key]
        if (next === undefined) return
        event.preventDefault()
        select(paths[next])
        tabsRef.current[next]?.focus()
      },
    }, labels.get(path), counts(entries.filter(entry => entry.path === path)))))

  function body() {
    if (read) return entries.map(call => h(ReadEntry, {
      key: call.callId, call, label: labels.get(call.path)!, single: calls.length === 1,
    }))
    // Keep the panel mounted as the second file arrives: DiffBlock owns its
    // fold, wrap and scroll state, and a toolbar button may still have focus.
    return h(React.Fragment, null, multiple && tabs(), h('div', {
      role: multiple ? 'tabpanel' : undefined, id, 'aria-labelledby': multiple ? tabId(paths.indexOf(active)) : undefined,
    }, entries.filter(entry => entry.path === active).map(call => h(Detail, { key: JSON.stringify([call.callId, call.path]), call }))))
  }

  return h(DisclosureRow, {
    icon: h(read ? IconBrowseOutlineRegular : IconEditOutlineRegular, { size: 14 }), title,
    rowClassName: CHAT_FILE_ROW_LINE_CLASS, leadingClassName: CHAT_FILE_LEADING_CLASS,
    contentClassName: 'dsh-claude-run-content', contentLayoutClassName: 'dsh-claude-run-layout',
    titleClassName: 'dsh-claude-run-title', open: expanded, onToggle: toggle,
    expandable: true, expandOnRowClick: true, keepContentWhenOpen: true,
    collapsedContent: h(React.Fragment, null,
      h('span', { className: 'dsh-claude-run-names', title: multiple ? undefined : first.path }, expanded && multiple ? null : [...labels.values()].join(copy('fileRunSeparator'))),
      calls.length !== paths.length ? h('span', { className: 'dsh-claude-run-repeat' }, calls.length === 1 ? copy('fileRunCall') : copy('fileRunCalls', { count: calls.length })) : null,
      counts(entries)),
  }, expanded ? h('div', { className: 'dsh-claude-run-body' }, body()) : undefined)
}
