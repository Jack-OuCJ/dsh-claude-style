/**
 * @capability composer
 * @features composer, context-stats, model, permissions, mascot
 * @risk The host replaces the composer with the transcript, leaving a frame with missing controls and a shifted toolbar.
 */
import { CONVERSATION_PARTS } from '@dsh-claude-style/engine/parts-table'
import { spec } from '../../fixtures/behaviour.mjs'
import { PRICED_STATS, PRICED_USAGE, seatStatsSession } from '../../fixtures/stats-session.mjs'

const stackPart = Object.keys(CONVERSATION_PARTS).find(stem => CONVERSATION_PARTS[stem] === 'composer-stack')

export default spec({ page: 'context-stats' }, ({ test }) => {
  test('a replacement composer keeps its toolbar and mascot on the first frame', async t => {
    await t.prefs({ statsPosition: 'footer', mascot: 'crab', mascotScope: 'all' })
    await seatStatsSession(t, PRICED_STATS, PRICED_USAGE)
    const session = t.host('conversation.session-attribute')
    const right = t.host('composer.right-slot')
    await t.page.evaluate(([session, seat, stackPart, right]) => {
      const column = document.querySelector(`[${session}="smoke-stats"]`)
      const composer = document.createElement('div')
      composer.setAttribute(seat, '')
      const stack = document.createElement('div')
      stack.className = `_${stackPart}_x_1`
      stack.append(...column.children)
      composer.append(stack)
      column.append(composer)
      const speed = document.createElement('span')
      speed.setAttribute('role', 'status')
      speed.setAttribute('aria-label', 'Speed: Ultrafast')
      speed.textContent = '⚡︎⚡︎'
      stack.querySelector(right).append(speed)
    }, [session, t.host.attribute('composer.seat'), stackPart, right])

    const kept = [t.surface('model.seat'), t.surface('stats.inline-line'), t.surface('mascot.crab')]
    const drawn = [t.surface('permissions.trigger'), t.surface('stats.meter-ring')]
    for (const selector of [...kept, ...drawn]) await t.page.locator(selector).first().waitFor({ state: 'visible' })
    await t.settle()

    const layout = t.surface.attribute('composer.responsive-layout')
    const frames = await t.page.evaluate(async ({ session, card, kept, drawn, right, layout }) => {
      const previous = document.querySelector(`[${session}="smoke-stats"]`)
      const nodes = kept.map(selector => previous.querySelector(selector))
      const next = previous.cloneNode(true)
      next.setAttribute(session, 'smoke-stats-after-switch')
      // The host re-creates its own subtree. Its markup carries no skin nodes or marks.
      const namespace = 'dsh-claude-'
      for (const node of next.querySelectorAll([...kept, ...drawn].join(', '))) node.remove()
      for (const node of [...next.querySelectorAll('*')]) {
        if ([...node.classList].some(name => name.startsWith(namespace))) node.remove()
        for (const attribute of node.getAttributeNames()) {
          if (attribute.startsWith(`data-${namespace}`)) node.removeAttribute(attribute)
        }
      }
      const positions = column => {
        const add = column.querySelector('#commands').getBoundingClientRect()
        const speed = column.querySelector(right + ' > [role="status"]').getBoundingClientRect()
        return {
          add: [Math.round(add.x), Math.round(add.y)],
          speed: [Math.round(speed.x), Math.round(speed.y)],
          layout: column.querySelector(card).getAttribute(layout),
        }
      }
      const before = positions(previous)
      const sample = () => ({
        positions: positions(next),
        same: nodes.map((node, i) => node !== null && node === next.querySelector(kept[i])),
        visible: [...kept, ...drawn].map(selector => (next.querySelector(selector)?.getBoundingClientRect().width ?? 0) > 0),
      })
      const first = await new Promise(resolve => requestAnimationFrame(() => {
        // Mount enough transcript rows to defer the shared registry's delivery.
        next.prepend(...Array.from({ length: 128 }, () => document.createElement('div')))
        previous.replaceWith(next)
        queueMicrotask(() => queueMicrotask(() => resolve(sample())))
      }))
      return { first, before }
    }, { session, kept, drawn, right, layout, card: t.host('composer.card') })

    t.expectThat.equal(frames.first.same, [true, true, true], 'the model seat, statistics line and mascot retain their live nodes')
    t.expectThat.equal(frames.first.visible, [true, true, true, true, true], 'all bottom controls are drawn before the scheduler pass')
    t.expectThat.equal(frames.first.positions, frames.before, 'the add button and speed indicator keep their first-frame positions')
  })
})
