import {
  CHANGE_HEADER_SELECTOR, CHANGE_PATH_SELECTOR, CHANGE_ROW_SELECTOR, CHANGES_CARD_SELECTOR, FILE_CARD_ATTRIBUTES,
  FILE_ERROR_ATTRIBUTE, FILE_PREVIEW_SELECTOR, FILE_SECTION_SELECTOR, FILE_TOGGLE_SELECTOR,
  MORE_FILE_SELECTOR, OPEN_APPLICATION_SELECTOR, OPEN_FILE_SELECTOR, PRESENTED_DESCRIPTION_SELECTOR,
  PRESENTED_FILE_SELECTOR, PRESENTED_GROUP_SELECTOR, SINGLE_FILE_SELECTOR, TURN_TAIL_SELECTOR,
} from '@dsh-claude-style/contracts/dom'
import { observeMarker, subscribeMutations } from '@dsh-claude-style/engine/bus'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { FeatureUi } from '../../core/feature'
import { createCopy } from '../../core/i18n'
import type manifest from './turn-files.manifest'
import COPY from './turn-files.copy.json'
import { fileArtwork } from './file-artwork'

const copy = createCopy(COPY)
const PART = 'data-dsh-claude-turn-file'
const EXTRA = 'data-dsh-claude-turn-extra'

/** Keep React's children in their original order. Appended labels are decorative:
 * ChangedFiles already names the button and describes its absolute path (D43). */
function decorations() {
  let previous: Element[] = []
  let current: Element[] = []
  function mark(node: Element, part: string) {
    if (node.getAttribute(PART) !== part) node.setAttribute(PART, part)
    current.push(node)
  }
  function extra(parent: Element, key: string, text?: string) {
    let node = parent.querySelector<HTMLElement>(`:scope > [${EXTRA}="${key}"]`)
    if (!node) {
      node = document.createElement('span')
      node.setAttribute(EXTRA, key)
      node.setAttribute('aria-hidden', 'true')
      parent.append(node)
    }
    if (text !== undefined && node.textContent !== text) node.textContent = text
    current.push(node)
    return node
  }
  function finish() {
    for (const node of previous) {
      if (current.includes(node)) continue
      if (node.hasAttribute(EXTRA)) node.remove()
      else node.removeAttribute(PART)
    }
    previous = current
    current = []
  }
  return { mark, extra, finish }
}
type Decorations = ReturnType<typeof decorations>

function counts(group: Element, { mark, extra }: Decorations) {
  mark(group, 'counts')
  const [plus, minus] = group.children
  if (!minus || minus.hasAttribute(EXTRA)) return
  // DSH's Counts uses grouped en-US integers across locales. A status is plain text.
  const added = plus?.textContent ?? ''
  const deleted = minus?.textContent ?? ''
  if (!/^\+(?:0|[1-9]\d{0,2}(?:,\d{3})*)$/.test(added) || !/^[-−](?:0|[1-9]\d{0,2}(?:,\d{3})*)$/.test(deleted)) return
  const zero = deleted.slice(1) === '0'
  mark(plus, added === '+0' && !zero ? 'hidden' : 'added')
  mark(minus, 'hidden')
  if (!zero || added === '+0') extra(group, 'deleted', `−${deleted.slice(1)}`)
}

function changeParts(card: Element) {
  const header = card.querySelector(CHANGE_HEADER_SELECTOR)
  if (!header) return null
  const [tile, titles] = header.children
  const [title, stat] = titles?.children ?? []
  const [total, hint] = stat?.children ?? []
  if (!tile?.firstElementChild?.matches('svg') || !total || !hint || title.childElementCount) return null
  return { header, tile, titles, title, stat, total, hint }
}

function changes(card: Element, view: Decorations) {
  const parts = changeParts(card)
  if (!parts) return
  const { header, tile, titles, title, stat, total, hint } = parts
  const single = card.matches(SINGLE_FILE_SELECTOR)
  if (single) {
    const description = card.querySelector(CHANGE_PATH_SELECTOR)
    if (!description || description.id !== header.getAttribute('aria-describedby')) return
    const name = description.textContent?.split(/[\\/]/).pop()
    const label = title.textContent ?? ''
    if (!name || !label.includes(name)) return
    // Preserve the host's verb, including locales that put it after the basename.
    const at = label.endsWith(name) ? label.length - name.length : label.indexOf(name)
    view.mark(title, 'hidden')
    view.extra(titles, 'prefix', label.slice(0, at).trim())
    view.extra(titles, 'name', name)
    view.extra(titles, 'suffix', label.slice(at + name.length).trim())
    view.mark(tile, 'operation')
  } else {
    view.mark(tile, 'collection')
    view.mark(title, 'title')
  }
  view.mark(card, single ? 'single' : 'changes')
  view.mark(header, 'header')
  view.mark(titles, 'titles')
  view.mark(stat, 'stat')
  view.mark(hint, 'hidden')
  view.extra(header, 'review', copy('review'))
  counts(total, view)
  for (const row of card.querySelectorAll(CHANGE_ROW_SELECTOR)) {
    const [path, figures] = row.children
    if (!figures || path.childElementCount) continue
    view.mark(row, 'row')
    view.mark(path, 'path')
    counts(figures, view)
  }
}

function fileParts(file: Element) {
  const preview = file.querySelector<HTMLButtonElement>(FILE_PREVIEW_SELECTOR)
  const [, icon, body] = file.children
  const [details, actions] = body?.children ?? []
  const [name, description] = details?.children ?? []
  if (!file.matches(PRESENTED_FILE_SELECTOR) || !(file.firstElementChild instanceof HTMLButtonElement) ||
      !icon?.firstElementChild?.matches('svg') || !actions ||
      !description?.matches(PRESENTED_DESCRIPTION_SELECTOR)) return null
  return { file, preview, icon, name, description, actions }
}

function deliveries(group: Element, view: Decorations) {
  const items = Array.from(group.children, fileParts)
  // A shared outline needs the entire group. A missing application menu only
  // affects its own row; the primary control can still mean reveal (D43).
  if (!items.length) return
  const single = group.matches(SINGLE_FILE_SELECTOR)
  const shared = items.every(item => item !== null)
  if (shared) view.mark(group, single ? 'delivery' : 'list')
  for (const item of items) {
    if (!item) continue
    const { file, icon, name, description, actions } = item
    if (shared) {
      view.mark(file, 'file')
      view.mark(icon, 'icon')
      view.mark(name, 'filename')
      view.mark(description, description.hasAttribute(FILE_ERROR_ATTRIBUTE) ? 'error' : 'description')
    }
    const art = fileArtwork(item.preview?.title ?? '', !single || !shared)
    if (art) {
      const glyph = view.extra(icon, 'glyph')
      if (glyph.dataset.artwork !== art.key) {
        glyph.innerHTML = art.svg
        glyph.style.color = art.color
        glyph.dataset.artwork = art.key
      }
      view.mark(icon.firstElementChild!, 'hidden')
    }
    const primary = actions.querySelector(OPEN_FILE_SELECTOR)
    if (!primary?.parentElement) continue
    const split = primary.parentElement
    view.mark(split, 'actions')
    view.mark(primary, 'primary')
    const menu = split.querySelector(MORE_FILE_SELECTOR)
    if (menu) view.mark(menu, 'menu')
    if (primary.querySelector(OPEN_APPLICATION_SELECTOR)) view.extra(primary, 'open', copy('open'))
  }
}

/** Observe each mounted turn tail through the shared bus (D40): its file
 * sections can arrive later or lose their enclosing card markers. */
function watch(tail: Element) {
  const view = decorations()
  function draw() {
    for (const card of tail.querySelectorAll(FILE_SECTION_SELECTOR)) {
      const group = card.querySelector(PRESENTED_GROUP_SELECTOR)
      if (card.matches(CHANGES_CARD_SELECTOR)) changes(card, view)
      else if (group?.parentElement === card) deliveries(group, view)
      else continue
      const toggle = card.querySelector(FILE_TOGGLE_SELECTOR)
      if (toggle) view.mark(toggle, 'toggle')
    }
    view.finish()
  }
  const stop = subscribeMutations(tail, {
    childList: true, characterData: true, subtree: true, attributes: true,
    attributeFilter: FILE_CARD_ATTRIBUTES,
  }, draw)
  draw()
  return { tail, draw, release() { stop(); view.finish() } }
}

export function install(_ctx: HostContext, ui: FeatureUi<typeof manifest>) {
  let mounted: ReturnType<typeof watch>[] = []
  const tails = observeMarker(TURN_TAIL_SELECTOR, sync)
  function sync() {
    const next = tails.all()
    for (const item of mounted) if (!next.includes(item.tail)) item.release()
    mounted = next.map(tail => mounted.find(item => item.tail === tail) ?? watch(tail))
  }
  ui.turnFiles = { onCopyChange() { for (const item of mounted) item.draw() } }
  sync()
  return () => {
    delete ui.turnFiles
    tails.release()
    for (const item of mounted) item.release()
  }
}
