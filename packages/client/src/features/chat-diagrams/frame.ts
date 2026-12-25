// Adapted from beex-labs/dsh-smart-ui client.js (8c4f1d52, LICENSE-smart-ui).
// D36: the local Mermaid bundle and this entry run only in the renderer frame.
import type { FlowDB } from 'mermaid/dist/diagrams/flowchart/flowDb.js'
import type { SequenceDB } from 'mermaid/dist/diagrams/sequence/sequenceDb.js'
import { renderSteps } from './frame-steps'
import type { DiagramRequest, DiagramResult } from './protocol'

declare const mermaid: typeof import('mermaid').default

const MAX_EDGES = 64
const MAX_LABEL = 256

function configure({ colors, compact }: DiagramRequest) {
  // D9: the image has its own document, so resolve the palette and fonts before layout.
  const { fontFamily, fontSize, layer, label, border, muted, background, accent } = colors
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    logLevel: 'fatal',
    suppressErrorRendering: true,
    maxEdges: MAX_EDGES,
    htmlLabels: false,
    look: 'classic',
    theme: 'base',
    // The sequence renderer overrides its individual actor, note and message sizes with this value.
    fontFamily, fontSize,
    themeVariables: {
      fontFamily, fontSize: `${fontSize}px`, background,
      primaryColor: layer, primaryTextColor: label, primaryBorderColor: border,
      lineColor: muted, arrowheadColor: muted, textColor: label, titleColor: label,
      edgeLabelBackground: background, clusterBkg: background, clusterBorder: border,
      signalColor: muted, sequenceNumberColor: background,
      noteBkgColor: layer, noteBorderColor: border, noteTextColor: label,
      activationBkgColor: layer, activationBorderColor: muted,
    },
    flowchart: {
      useMaxWidth: false, curve: 'rounded', diagramPadding: 8,
      padding: compact ? 7 : 10, wrappingWidth: compact ? 136 : 216,
      nodeSpacing: compact ? 16 : 24, rankSpacing: compact ? 28 : 40,
    },
    sequence: {
      useMaxWidth: false, mirrorActors: false,
      diagramMarginX: 8, diagramMarginY: 12,
      width: compact ? 72 : 120, height: Math.max(40, fontSize * 2.5),
      actorMargin: compact ? 12 : 48, messageMargin: compact ? 26 : 32,
      wrapPadding: compact ? 6 : 10,
      actorFontFamily: fontFamily, messageFontFamily: fontFamily, noteFontFamily: fontFamily,
    },
    themeCSS: `
      .node rect.basic, rect.actor { rx: 8px; ry: 8px; }
      .actor-line { stroke-width: 1; stroke-dasharray: 4 4; }
      .edgeLabel rect { opacity: 1; }
      .edge-thickness-normal.flowchart-link { stroke-width: 1.5; }
      .node.accent > .label-container, .node[data-current] > .label-container,
      [data-current] rect.actor, .actor-top[data-current] {
        stroke: ${accent}; stroke-width: 2;
        fill: color-mix(in srgb, ${accent} 10%, ${layer});
      }
      .node.accent .label .text-inner-tspan, [data-current] .text-inner-tspan,
      [data-current] text.actor > tspan, .messageText[data-current] {
        fill: color-mix(in srgb, ${accent} 50%, ${label}); font-weight: 600;
      }
      [data-et="message"][data-current], [data-et="edge"][data-current] {
        stroke: ${accent}; stroke-width: 2.5;
      }
    `,
  })
}

// Bound the expanded input before Mermaid measures labels or invokes the layout engine.
async function parse(source: string) {
  const diagram = await mermaid.mermaidAPI.getDiagramFromText(source)
  if (diagram.type === 'flowchart-v2') {
    const db = diagram.db as FlowDB
    const nodes = db.getVertices()
    const edges = db.getEdges()
    const groups = db.getSubGraphs()
    if (!nodes.size || nodes.size + groups.length > 48 || edges.length > MAX_EDGES
      || db.getClasses().size || edges.defaultStyle?.length
      || groups.some(group => group.title.length > MAX_LABEL)
      || edges.some(edge => edge.style?.length || edge.text.length > MAX_LABEL)) {
      throw new Error('Unsupported flowchart')
    }
    for (const node of nodes.values()) {
      if (node.link || node.icon || node.img || node.haveCallback || node.styles.length
        || node.id.length > MAX_LABEL || (node.text ?? '').length > MAX_LABEL) throw new Error('Unsupported node')
    }
    return db
  }
  if (diagram.type !== 'sequence') throw new Error('Unsupported diagram')
  const db = diagram.db as SequenceDB
  const actors = db.getActors()
  const messages = db.getMessages()
  if (!actors.size || actors.size > 16 || messages.length > MAX_EDGES
    || messages.some(({ message }) => typeof message === 'string' && message.length > MAX_LABEL)) {
    throw new Error('Unsupported sequence')
  }
  for (const actor of actors.values()) {
    if (actor.name.length > MAX_LABEL || actor.description.length > MAX_LABEL
      || Object.keys(actor.links).length || Object.keys(actor.properties).length) {
      throw new Error('Unsupported participant')
    }
  }
  return db
}

async function draw(source: string) {
  // Mermaid measures text in a connected DOM. A failed draw can leave its measuring nodes behind.
  const container = document.createElement('div')
  document.body.append(container)
  try {
    const { svg } = await mermaid.render('diagram', source, container)
    // Mermaid serializes HTML. Decode entities in an inert document before serializing standalone XML.
    const root = new DOMParser().parseFromString(svg, 'text/html').body.firstElementChild
    if (!(root instanceof SVGSVGElement) || root.querySelector('foreignObject, image, a, script, [href]')) {
      throw new Error('Unsupported SVG')
    }
    const { width, height } = root.viewBox.baseVal
    if (!(width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 8_000_000)) {
      throw new Error('Invalid diagram size')
    }
    root.setAttribute('width', String(width))
    root.setAttribute('height', String(height))
    return root
  } finally {
    container.remove()
  }
}

async function render(request: DiagramRequest): Promise<DiagramResult> {
  configure(request)
  const db = await parse(request.source)
  const title = db.getAccTitle() || db.getDiagramTitle() || db.getAccDescription() || ''
  const root = await draw(request.source)
  // Only an explicit class marks an example as unread. A label alone says
  // nothing about the state, and diagrams never read the actual session list.
  for (const box of root.querySelectorAll<SVGRectElement>('.node.unread > rect.basic')) {
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
    dot.setAttribute('cx', String(box.x.baseVal.value + box.width.baseVal.value - 5))
    dot.setAttribute('cy', String(box.y.baseVal.value + 5))
    dot.setAttribute('r', '4')
    dot.style.fill = request.colors.unread
    dot.style.stroke = request.colors.background
    box.after(dot)
  }
  const svg = new XMLSerializer().serializeToString(root)
  const steps = request.steps ? renderSteps(root, db) : []
  return { svg, width: root.viewBox.baseVal.width, title, steps }
}

mermaid.startOnLoad = false
window.addEventListener('message', async (event: MessageEvent<DiagramRequest>) => {
  const port = event.ports[0]
  if (event.source !== window.parent || !port) return
  try {
    port.postMessage(await render(event.data))
  } catch {
    // D12: only this fence reports failure. Parser diagnostics can include private message text.
    port.postMessage(null)
  } finally {
    port.close()
  }
})
