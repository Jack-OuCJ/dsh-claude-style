/**
 * Growth arriving in consecutive frames stops restarting the whole-column
 * glide, and a later pause brings it back (D118).
 *
 * @capability chat-follow
 * @features chat-follow
 * @risk A high-TPS reasoning stream keeps a WAAPI animation on the entire transcript active every frame; leaving it running degrades long sessions, while never resuming after a pause removes the visible glide.
 */
import { spec } from '../../fixtures/behaviour.mjs'
import { FOLLOWING_TAIL_ATTRIBUTE, STREAMING_ATTRIBUTE } from '@dsh-claude-style/contracts/dom'

export default spec({ page: 'chat-follow' }, ({ test }) => {
  test('dense streamed growth stops creating column animations and a pause restores them', async (t) => {
    const flowSelector = t.host('chat.flow')
    const scrollerSelector = t.host('chat.scroller')
    await t.prefs({ chatAnimations: true, motion: 'full' })

    const result = await t.page.evaluate(async ([flowSel, scrollerSel, followAttr, streamAttr]) => {
      const frame = document.querySelector(flowSel)
      const viewport = document.querySelector(scrollerSel)
      if (!(frame instanceof HTMLElement) || viewport === null || frame.parentElement === null) throw new Error('dense slide: missing chat frame or scroller')
      frame.parentElement.setAttribute(followAttr, '')

      const live = document.createElement('section')
      const body = document.createElement('div')
      body.setAttribute(streamAttr, '')
      body.style.height = '700px'
      live.append(body)
      frame.append(live)
      viewport.scrollTop = viewport.scrollHeight
      const nextPaint = () => new Promise(resolve => requestAnimationFrame(resolve))
      const slideMs = CSSNumericValue.parse(getComputedStyle(frame).getPropertyValue('--dsh-claude-duration-slide').trim()).to('ms').value
      const pause = async () => {
        const started = performance.now()
        do { await nextPaint() } while (performance.now() - started < slideMs)
      }
      const grow = async () => {
        const previous = viewport.scrollTop
        body.style.height = `${body.offsetHeight + 12}px`
        viewport.scrollTop = viewport.scrollHeight
        const distance = viewport.scrollTop - previous
        const time = await nextPaint()
        const shift = new DOMMatrix(getComputedStyle(frame).transform).m42
        return { time, distance, shift }
      }
      // Let the mount establish the size baseline before the first isolated growth (D118).
      await pause()
      await grow()
      await pause()

      let created = 0
      let column
      const original = Element.prototype.animate
      // cost: D118 — counting created column animations requires wrapping the browser method.
      Element.prototype.animate = function (...args) {
        const animation = original.apply(this, args)
        if (this === frame) column = animation
        if (this instanceof Element && this.closest(flowSel) !== null) created += 1
        return animation
      }
      try {
        const first = await grow()
        const initial = column !== undefined
        let sample = first
        let restingSince = null
        let longestRest = 0
        // A complete glide could have played while growth continued (D92, D118).
        while (sample.time - first.time < slideMs * 2) {
          const previous = created
          sample = await grow()
          if (sample.distance > 0 && sample.shift === 0 && created === previous) {
            restingSince ??= sample.time
            longestRest = Math.max(longestRest, sample.time - restingSince)
          } else restingSince = null
        }
        await pause()
        const beforePause = created
        column = undefined
        const resumed = await grow()
        // The compositor can advance between creation and the next paint (D92).
        if (column === undefined) throw new Error('dense slide: no column glide after a pause')
        resumed.start = new DOMMatrix(column.effect.getKeyframes()[0].transform).m42
        return { initial, longestRest, slideMs, denseShift: sample.shift, beforePause, afterPause: created, resumed }
      } finally {
        // cost: D118 — return the browser method once the animation count is read.
        Element.prototype.animate = original
        live.remove()
      }
    }, [flowSelector, scrollerSelector, FOLLOWING_TAIL_ATTRIBUTE, STREAMING_ATTRIBUTE])

    const detail = JSON.stringify(result)
    t.expectThat.equal(result.initial, true, `the isolated growth glides before denseness takes hold (${detail})`)
    t.expectThat.equal(result.longestRest >= result.slideMs, true, `dense growth holds its animation count steady for a glide (${detail})`)
    t.expectThat.equal(result.denseShift, 0, `the column rests at its host position while dense (${detail})`)
    t.expectThat.equal(result.afterPause > result.beforePause && result.resumed.shift > 0, true, `a pause restores the glide (${detail})`)
    t.expectThat.equal(result.resumed.start, result.resumed.distance, `the glide starts at the host's actual scroll displacement (${detail})`)
  }, { frames: true })
})
