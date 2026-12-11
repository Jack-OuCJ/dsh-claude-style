/**
 * @capability attention-notifications
 * @features attention-notifications
 * @risk A notice shows the wrong conversation, repeats an older reply, or stays active after focus returns.
 */
import { expect, test } from 'vitest'
import { cdp } from 'vitest/browser'
import { notificationPermission } from '@dsh-claude-style/client/pure'
import { createNotificationDelivery, createNotificationDisplay } from '@dsh-claude-style/client/mechanisms'
import type { HostSessionHistoryPage } from '@dsh-claude-style/contracts/services'
import type { HostContext } from '@dsh-claude-style/engine/host'

async function sitePermissions() {
  const session = cdp()
  // The browser-only TS project also compiles the client, so it does not load the
  // provider's Node-wide type augmentation. Check the actual provider capability.
  if (!('send' in session) || typeof session.send !== 'function') throw new Error('This test requires browser CDP access')
  const send = session.send.bind(session)
  const { targetInfo } = await send('Target.getTargetInfo')
  const origin = location.origin
  const browserContextId = targetInfo.browserContextId
  return {
    permit: (setting: 'prompt' | 'granted' | 'denied') => send('Browser.setPermission', {
      permission: { name: 'notifications' }, setting, origin, browserContextId,
    }),
    reset: () => send('Browser.resetPermissions', { browserContextId }),
  }
}

test('site permission, notification clicks and cleanup use the browser Notification API', async () => {
  const { permit, reset } = await sitePermissions()
  const display = createNotificationDisplay()
  try {
    await permit('prompt')
    expect(notificationPermission()).toBe('default')
    await permit('denied')
    expect(notificationPermission()).toBe('denied')
    await permit('granted')
    expect(notificationPermission()).toBe('granted')

    const prompt = display.show({ event: 'permission', sessionId: 'parent' })
    const finished = display.show({ event: 'finished', sessionId: 'other' })
    if (!prompt || !finished) throw new Error('Granted notifications should be created')
    expect(prompt).toBeInstanceOf(Notification)
    expect(prompt.body).not.toBe(finished.body)
    expect(prompt.tag).not.toBe(finished.tag)
    expect(prompt.silent).toBe(true)
    expect(typeof prompt.onclick).toBe('function')
    // Vitest runs this page inside a same-origin frame. Focus its parent first
    // so handling the browser notification's click must bring this window back.
    window.parent.focus()
    expect(document.hasFocus()).toBe(false)
    prompt.dispatchEvent(new Event('click'))
    expect(document.hasFocus()).toBe(true)
    expect(prompt.onclick).toBeNull()
    expect(typeof finished.onclick).toBe('function')
    display.clear()
    expect(finished.onclick).toBeNull()
    expect(finished.onerror).toBeNull()
    expect(finished.onclose).toBeNull()
  } finally {
    display.clear()
    await reset()
  }
})

type PageRequest = { address: { kind: string, sessionId: string }, beforeSeq?: number }
type HistoryRead = (request: PageRequest, signal: AbortSignal) => Promise<{ ok: true, value: HostSessionHistoryPage }>
const record = (seq: number, type: string, data: unknown) => ({ type: 'event', event: { seq, type, data } })
const assistant = (seq: number, turn: number, content: unknown[]) => record(seq, 'assistant/message', { turn, message: { content } })
const text = (text: string) => ({ type: 'text', text })

/** The surrounding host supplies the title and backwards history; the browser displays real notifications. */
function hostWithHistory(read: HistoryRead, method: 'events' | 'page' = 'events'): HostContext {
  const services: Record<string, unknown> = {
    sessions: { list: { getSnapshot: () => ({
      byId: {
        finished: { title: '  Background conversation  ' },
        child: { origin: 'subagent', parentId: 'finished' },
        unnamed: { displayTitle: 'Workspace name' },
      },
      projectionsBySession: { finished: { values: { subagentCatalog: [{ id: 'child', label: 'Session asking a question' }] } } },
    }) } },
    'remote.session': { [method]: read },
  }
  return { get: name => services[name], effect: () => {} }
}

test('a completed turn supplies its own title and plain reply, while an input request keeps its cue', async () => {
  const { permit, reset } = await sitePermissions()
  const reads: PageRequest[] = []
  const delivery = createNotificationDelivery(hostWithHistory(async request => {
    reads.push(request)
    const session = request.address.sessionId
    const records = session === 'unnamed' ? [
      record(1, 'turn/start', { turn: 1 }), assistant(2, 1, [text('Previous reply')]), record(3, 'turn/end', { turn: 1 }),
      record(4, 'turn/start', { turn: 2 }), assistant(5, 2, [{ type: 'reasoning', text: 'Hidden reasoning' }]), record(6, 'turn/end', { turn: 2 }),
    ] : request.beforeSeq === undefined ? [
      record(21, 'turn/start', { turn: 3 }), assistant(22, 3, [text('Unfinished next reply')]),
    ] : request.beforeSeq === 21 ? [
      assistant(12, 2, [{ type: 'tool-call', name: 'ignored' }]), record(20, 'turn/end', { turn: 2 }),
    ] : [
      record(10, 'turn/start', { turn: 2 }),
      assistant(11, 2, [text('## Result\n\n**Hello**, [world](https://example.test).  \n`All done` &amp; safe. <!-- hidden -->\n\n| A | B |\n| --- | --- |\n| C | D |')]),
    ]
    return { ok: true, value: { records, hasMore: session === 'finished' && request.beforeSeq !== 12 } }
  }), () => true)
  try {
    await permit('granted')
    const finished = await delivery.deliver({ event: 'finished', sessionId: 'finished' })
    const prompt = await delivery.deliver({ event: 'permission', sessionId: 'child' })
    const empty = await delivery.deliver({ event: 'finished', sessionId: 'unnamed' })
    expect(reads.map(read => [read.address, read.beforeSeq])).toEqual([
      [{ kind: 'session', sessionId: 'finished' }, undefined],
      [{ kind: 'session', sessionId: 'finished' }, 21],
      [{ kind: 'session', sessionId: 'finished' }, 12],
      [{ kind: 'session', sessionId: 'unnamed' }, undefined],
    ])
    expect(finished?.title).toBe('Background conversation')
    expect(finished?.body).toBe('Result Hello, world. All done & safe. A B C D')
    expect(prompt?.title).toBe('Session asking a question')
    expect(prompt?.body).toBe('A session needs your input.')
    expect(prompt?.tag).not.toBe(finished?.tag)
    expect(empty?.title).toBe('DeepSeek Harness')
    expect(empty?.body).toBe('A task has ended.')
    const inputAfterFinish = await delivery.deliver({ event: 'permission', sessionId: 'finished' })
    expect(inputAfterFinish?.tag).toBe(finished?.tag)
  } finally {
    delivery.clear()
    await reset()
  }
})

test('concurrent reads stay with their session and foreground cleanup cancels pending completion notices', async () => {
  const { permit, reset } = await sitePermissions()
  const reads = new Map<string, { signal: AbortSignal, finish(reply: string): void }>()
  const ctx = hostWithHistory(({ address }, signal) => new Promise(resolve => {
    reads.set(address.sessionId, { signal, finish: reply => resolve({ ok: true, value: { hasMore: false, records: [
      record(1, 'turn/start', { turn: 1 }), assistant(2, 1, [text(reply)]), record(3, 'turn/end', { turn: 1 }),
    ] } }) })
  }), 'page')
  let background = true
  const delivery = createNotificationDelivery(ctx, () => background)
  try {
    await permit('granted')
    const finished = delivery.deliver({ event: 'finished', sessionId: 'finished' })
    const other = delivery.deliver({ event: 'finished', sessionId: 'child' })
    const replaced = delivery.deliver({ event: 'permission', sessionId: 'finished' })
    expect(reads.get('finished')?.signal.aborted).toBe(true)
    expect(reads.get('child')?.signal.aborted).toBe(false)
    const emoji = '👩🏽‍💻'
    reads.get('child')?.finish(emoji.repeat(170))
    reads.get('finished')?.finish('superseded reply')
    expect(await finished).toBeUndefined()
    const otherNote = await other
    const request = await replaced
    expect(otherNote?.title).toBe('Session asking a question')
    expect(otherNote?.body).toBe(`${emoji.repeat(159)}…`)
    expect(otherNote?.tag).not.toBe(request?.tag)

    const pending = delivery.deliver({ event: 'finished', sessionId: 'unnamed' })
    background = false
    delivery.clear()
    expect(otherNote?.onclick).toBeNull()
    expect(request?.onclick).toBeNull()
    expect(reads.get('unnamed')?.signal.aborted).toBe(true)
    reads.get('unnamed')?.finish('late reply')
    expect(await pending).toBeUndefined()
    expect(await delivery.deliver({ event: 'permission', sessionId: 'unnamed' })).toBeUndefined()
  } finally {
    delivery.clear()
    await reset()
  }
})
