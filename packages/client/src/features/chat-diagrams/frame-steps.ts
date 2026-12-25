import type { FlowDB } from 'mermaid/dist/diagrams/flowchart/flowDb.js'
import type { SequenceDB } from 'mermaid/dist/diagrams/sequence/sequenceDb.js'
import type { DiagramResult } from './protocol'

interface Step {
  text: string
  highlight: Element[]
}

function describe(from: Element, to: Element, message: string) {
  const direction = `${from.textContent.trim()} → ${to.textContent.trim()}`
  return message ? `${direction}：${message}` : direction
}

function indexElements(root: SVGSVGElement, selector: string) {
  const entries = [...root.querySelectorAll(selector)].map(element => [element.getAttribute('data-id'), element] as const)
  return new Map(entries)
}

// Mermaid 12.1.0 identifies participants and arrows by data-id. Its message text
// is one sibling per rendered line immediately before the corresponding arrow.
function sequenceSteps(root: SVGSVGElement, db: SequenceDB): Step[] {
  const types = db.LINETYPE
  const annotations = new Set<number>([types.NOTE, types.ACTIVE_START, types.ACTIVE_END,
    types.AUTONUMBER, types.RECT_START, types.RECT_END])
  const arrows = new Set<number>([types.SOLID, types.DOTTED, types.SOLID_POINT, types.DOTTED_POINT])
  const actors = indexElements(root, '[data-et="participant"]')
  const lines = indexElements(root, '[data-et="message"]')
  const steps: Step[] = []
  for (const { type, id, from, to } of db.getMessages()) {
    if (type === undefined) return []
    if (annotations.has(type)) continue
    // Reject control structures and ambiguous directions as a whole, including par and alt.
    if (!arrows.has(type) || !from || !to) return []
    const sender = actors.get(from)
    const recipient = actors.get(to)
    const line = lines.get(`i${id}`)
    if (!sender || !recipient || !line || line.getAttribute('data-from') !== from
      || line.getAttribute('data-to') !== to) return []
    const labels: Element[] = []
    let label = line.previousElementSibling
    while (label?.classList.contains('messageText')) {
      labels.unshift(label)
      label = label.previousElementSibling
    }
    if (!labels.length) return []
    const message = labels.map(label => label.textContent).join(' ').trim()
    steps.push({ text: describe(sender, recipient, message), highlight: [recipient, line, ...labels] })
  }
  return steps.length === lines.size ? steps : []
}

function flowSteps(root: SVGSVGElement, db: FlowDB): Step[] {
  const vertices = db.getVertices()
  const edges = db.getEdges()
  if (edges.length !== vertices.size - 1 || db.getSubGraphs().length
    || edges.some(edge => edge.type !== 'arrow_point' || edge.stroke === 'invisible')) return []

  // Follow a single path from its unique source, independent of declaration order.
  // Checking coverage also excludes a disconnected cycle alongside a valid path.
  const outgoing = new Map(edges.map(edge => [edge.start, edge]))
  const destinations = new Set(edges.map(edge => edge.end))
  if (outgoing.size !== edges.length || destinations.size !== edges.length) return []
  const first = [...vertices.values()].find(vertex => !destinations.has(vertex.id))
  if (!first) return []
  const lines = indexElements(root, '[data-et="edge"]')
  const labels = indexElements(root, '.edgeLabel .label')
  if (lines.size !== edges.length) return []
  const steps: Step[] = []
  let current = first
  for (let i = 0; i < edges.length; i++) {
    const edge = outgoing.get(current.id)
    if (!edge?.id) return []
    const next = vertices.get(edge.end)
    if (!next) return []
    const sender = root.getElementById(`${root.id}-${current.domId}`)
    const recipient = root.getElementById(`${root.id}-${next.domId}`)
    const line = lines.get(edge.id)
    const label = labels.get(edge.id)
    if (!sender || !recipient || !line || (edge.text && !label)) return []
    const highlight = [recipient, line]
    if (label) highlight.push(label)
    steps.push({ text: describe(sender, recipient, label?.textContent.trim() ?? ''), highlight })
    current = next
  }
  return steps
}

export function renderSteps(root: SVGSVGElement, db: FlowDB | SequenceDB): DiagramResult['steps'] {
  const steps = 'getMessages' in db ? sequenceSteps(root, db) : flowSteps(root, db)
  if (!steps.length) return []
  // Static emphasis must not compete with the current recipient. The original
  // image is already serialized; all snapshots share this one detached DOM.
  for (const node of root.querySelectorAll('.node.accent')) node.classList.remove('accent')
  for (const label of root.querySelectorAll<SVGTextElement>('text.messageText')) label.style.removeProperty('font-weight')
  const serializer = new XMLSerializer()
  let remaining = 1_000_000 // UTF-16 code units across all snapshots in this response.
  return steps.map(({ text, highlight }) => {
    for (const element of highlight) element.setAttribute('data-current', '')
    const svg = serializer.serializeToString(root)
    remaining -= svg.length + text.length
    if (remaining < 0) throw new Error('Step images exceed budget')
    for (const element of highlight) element.removeAttribute('data-current')
    return { text, svg }
  })
}
