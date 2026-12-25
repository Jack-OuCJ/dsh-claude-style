/**
 * The idle hint the composer shows while its field stands empty, read on the
 * built page: the host's own hint, which the skin rewrites in the shell's
 * language, and the stand-in the skin draws for a card whose host has taken its
 * hint away.
 *
 * @capability composer-hint
 * @features composer
 * @risk The hint uses the wrong language, is missing from an empty attachment draft, or covers uncommitted IME text.
 */
import { spec, host, surface } from '../../fixtures/behaviour.mjs'
import { openAttachmentForm } from '../../fixtures/attachment-form.mjs'

const CARD = host('composer.card')
const FIELD = host('composer.input')
const HINT = host('composer.placeholder')
const LABEL = host('composer.placeholder-attribute')
const COMPOSING = host('composer.composing')
const STAND_IN = surface.attribute('composer.hint-standin')
const COMPOSING_CARD = surface.attribute('composer.composing-card')

/** The field's label, the host's hint and the skin's stand-ins, all read off the card. */
function readHint(t) {
  return t.page.evaluate(([card, field, hint, label, standIn, composingCard]) => {
    const element = document.querySelector(card)
    const hostHint = element.querySelector(`${hint}:not([${standIn}])`)
    return {
      label: element.querySelector(field)?.getAttribute(label) ?? null,
      composing: element.hasAttribute(composingCard),
      hint: hostHint?.textContent ?? null,
      hostVisibility: hostHint === null ? null : getComputedStyle(hostHint).visibility,
      // The host wraps its words in an element of its own; the skin writes the
      // words and must leave that element standing.
      children: hostHint?.childElementCount ?? 0,
      standIns: [...element.querySelectorAll(`[${standIn}]`)].map((node) => node.textContent),
      visibleStandIns: [...element.querySelectorAll(`[${standIn}]`)]
        .filter(node => getComputedStyle(node).visibility === 'visible')
        .map(node => node.textContent),
      standInVisibility: [...element.querySelectorAll(`[${standIn}]`)].map((node) => getComputedStyle(node).visibility),
    }
  }, [CARD, FIELD, HINT, LABEL, STAND_IN, COMPOSING_CARD])
}

export default spec({ page: 'composer' }, ({ test }) => {
  test('the default hint is ready in the mounting batch and custom slot content stays intact', async t => {
    const frame = await t.page.evaluate(async ([card, hint]) => {
      const composer = document.querySelector(card)
      const original = composer.querySelector(hint)
      const replacement = original.cloneNode(false)
      const anchor = document.createElement('span')
      const words = document.createTextNode('Message or run a task, / commands, @ files or sessions')
      anchor.append(words)
      replacement.append(anchor)
      const beforePaint = write => new Promise(resolve => requestAnimationFrame(() => {
        write()
        queueMicrotask(() => queueMicrotask(() => resolve({
          copy: replacement.textContent,
          sameAnchor: replacement.firstChild === anchor,
          sameText: anchor.firstChild === words,
        })))
      }))
      const first = await beforePaint(() => {
        const history = document.createElement('div')
        history.append(...Array.from({ length: 128 }, () => document.createElement('div')))
        composer.parentElement.prepend(history)
        original.replaceWith(replacement)
      })
      const custom = await beforePaint(() => { words.data = 'Message or run a task about the remaining scenarios.' })
      const fallback = await beforePaint(() => { words.data = 'Message or run a task, / commands, @ files or sessions' })
      return { first, custom, fallback }
    }, [CARD, HINT])
    t.expectThat.equal(frame.first, { copy: 'Type / for commands', sameAnchor: true, sameText: true }, 'the first frame has the skin hint and preserves the slot’s nodes')
    t.expectThat.equal(frame.custom, { ...frame.first, copy: 'Message or run a task about the remaining scenarios.' }, 'a custom slot answer stays untouched even with a familiar opening')
    t.expectThat.equal(frame.fallback, frame.first, 'the default returns in the same batch when the slot clears')
  })

  test('the host\'s own hint carries the skin\'s words in the shell\'s language', async (t) => {
    const english = await readHint(t)
    t.expectThat.equal(english.hint, 'Type / for commands', 'the hint of the empty composer in English')
    t.expectThat.equal(english.children, 1, 'the host\'s own element inside the hint, still standing after the words were written')
    await t.page.evaluate(() => window.__dshSmokeHost.setSmokeLocale('zh'))
    await t.settle()
    t.expectThat.equal((await readHint(t)).hint, '输入 / 以使用命令', 'the hint of the empty composer in Chinese')
    await t.page.evaluate(() => window.__dshSmokeHost.setSmokeLocale('en'))
    await t.settle()
    t.expectThat.equal((await readHint(t)).hint, 'Type / for commands', 'the hint once the interface is back in English')
  })

  test('a composition hides the host\'s hint until it lands', async (t) => {
    t.expectThat.equal((await readHint(t)).hostVisibility, 'visible', 'the host hint of the idle composer')
    t.expectThat.equal((await readHint(t)).composing, false, 'the card of the idle composer carries no composition mark')
    await t.page.evaluate(([field, composing]) => {
      document.querySelector(field)?.setAttribute(composing, '')
    }, [FIELD, COMPOSING])
    await t.settle()
    t.expectThat.equal((await readHint(t)).composing, true, 'the card marked while a composition is in flight')
    t.expectThat.equal((await readHint(t)).hostVisibility, 'hidden', 'the host hint while a composition is in flight')
    await t.page.evaluate(([field, composing]) => {
      document.querySelector(field)?.removeAttribute(composing)
    }, [FIELD, COMPOSING])
    await t.settle()
    t.expectThat.equal((await readHint(t)).composing, false, 'the card unmarked once the composition has landed')
    t.expectThat.equal((await readHint(t)).hostVisibility, 'visible', 'the host hint once the composition has landed')
  })

  test('a card the host leaves without a hint draws the skin\'s own, once, in the shell\'s language', async (t) => {
    await openAttachmentForm(t)
    t.expectThat.equal((await readHint(t)).label, 'Message or run a task, / commands, @ files or sessions', 'the field of the attachment form')
    t.expectThat.equal((await readHint(t)).standIns, ['Type / for commands'], 'the hint a card with no hint of the host\'s draws')
    await t.page.evaluate(() => window.__dshSmokeHost.setSmokeLocale('zh'))
    await t.settle()
    t.expectThat.equal((await readHint(t)).standIns, ['输入 / 以使用命令'], 'the stand-in once the interface is in Chinese')
  })

  test('the inline plus and attachment hint share the editor row', async (t) => {
    await openAttachmentForm(t)
    await t.page.evaluate(([card, field]) => {
      const composer = document.querySelector(card)
      const grow = composer.querySelector(field).parentElement
      const scroll = document.createElement('div')
      scroll.setAttribute('data-input-scroll', '')
      grow.before(scroll)
      scroll.append(grow)
    }, [CARD, FIELD])
    for (const [width, dark] of [[600, false], [340, true]]) {
      await t.page.evaluate(([card, width, dark]) => {
        document.querySelector(card).style.width = `${width}px`
        document.body.toggleAttribute('data-ds-dark-theme', dark)
      }, [CARD, width, dark])
      await t.settle()
      const state = await t.page.evaluate(([card, field, standIn, control]) => {
        const composer = document.querySelector(card)
        const plus = composer.querySelector(`button[${control}="commands"]`)
        const editor = composer.querySelector(field).getBoundingClientRect()
        const hint = composer.querySelector(`[${standIn}]`).getBoundingClientRect()
        const image = composer.querySelector('img').getBoundingClientRect()
        const box = plus.getBoundingClientRect()
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return {
          leftOfEditor: box.right < editor.left,
          belowImage: image.bottom <= box.top,
          hintAligned: Math.abs(hint.left - editor.left) <= 1 && Math.abs(hint.top - editor.top) <= 2,
          clickable: plus.contains(hit),
        }
      }, [CARD, FIELD, STAND_IN, surface.attribute('composer.control')])
      t.expectThat.equal(state, { leftOfEditor: true, belowImage: true, hintAligned: true, clickable: true }, `the editor row at ${width}px`)
    }
    await t.page.evaluate((field) => {
      const editor = document.querySelector(field)
      editor.textContent = 'An image with a caption'
      editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
    }, FIELD)
    await t.settle()
    t.expectThat.equal((await readHint(t)).standIns, [], 'the hint leaves when a caption is entered')
  })

  test('the attachment hint is hidden during composition and returns when the draft stays empty', async (t) => {
    await openAttachmentForm(t)
    t.expectThat.equal((await readHint(t)).visibleStandIns, ['Type / for commands'], 'the hint is visible before composition')
    // The host flags the field for the span of a composition and announces each
    // keystroke inside it with an input event; a hint written under that span
    // makes the browser drop the letters typed but not committed.
    await t.page.evaluate(([field, composing]) => {
      const input = document.querySelector(field)
      input.setAttribute(composing, '')
      input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText' }))
    }, [FIELD, COMPOSING])
    await t.page.evaluate(() => window.__dshSmokeHost.setSmokeLocale('zh'))
    await t.settle()
    const during = await readHint(t)
    t.expectThat.equal(during.standIns, ['Type / for commands'], 'the hint remains in the DOM without rewriting its text')
    t.expectThat.equal(during.visibleStandIns, [], 'the hint does not cover the text being composed')
    t.expectThat.equal((await readHint(t)).standInVisibility, ['hidden'], 'the stand-in hidden while a composition is in flight')
    // compositionend reaches this page before the host's keymap has dropped its
    // flag: the flag goes in the same task, and the frame the settle waits for
    // is the one after it.
    await t.page.evaluate(([field, composing]) => {
      const input = document.querySelector(field)
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }))
      input.removeAttribute(composing)
    }, [FIELD, COMPOSING])
    await t.settle()
    t.expectThat.equal((await readHint(t)).visibleStandIns, ['输入 / 以使用命令'], 'cancelling composition restores the hint in the current language')
    t.expectThat.equal((await readHint(t)).standIns, ['输入 / 以使用命令'], 'the stand-in once the composition has landed')
    t.expectThat.equal((await readHint(t)).standInVisibility, ['visible'], 'the stand-in visible once the composition has landed')
    await t.page.evaluate(() => window.__dshSmokeHost.setSmokeLocale('en'))
  })

  test('the attachment hint stays gone when composition commits text', async (t) => {
    await openAttachmentForm(t)
    await t.page.evaluate(([field, composing]) => {
      const input = document.querySelector(field)
      input.setAttribute(composing, '')
      input.textContent = 'nihao'
      input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, inputType: 'insertCompositionText' }))
    }, [FIELD, COMPOSING])
    await t.settle()
    t.expectThat.equal((await readHint(t)).visibleStandIns, [], 'the hint is hidden over the preedit text')
    await t.page.evaluate(([field, composing]) => {
      const input = document.querySelector(field)
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '你好' }))
      input.textContent = '你好'
      input.removeAttribute(composing)
      input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    }, [FIELD, COMPOSING])
    await t.settle()
    t.expectThat.equal(await t.page.locator(FIELD).textContent(), '你好', 'the committed caption remains intact')
    t.expectThat.equal((await readHint(t)).standIns, [], 'the committed caption no longer needs a hint')
  })
})
