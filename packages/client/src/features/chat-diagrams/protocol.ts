export interface DiagramRequest {
  source: string
  steps: boolean
  compact: boolean
  colors: {
    layer: string
    label: string
    muted: string
    border: string
    accent: string
    background: string
    unread: string
    fontSize: number
    fontFamily: string
  }
}

export interface DiagramResult {
  svg: string
  width: number
  title: string
  steps: { text: string, svg: string }[]
}

// Bound work before parsing. The renderer also limits the expanded graph, since
// Mermaid can describe many edges in a single short statement.
export function acceptsDiagram(source: string) {
  return source.length <= 12000 && source.split(/\n|;/).length <= 160
    && /^\s*(?:flowchart|graph|sequenceDiagram)\b/i.test(source)
    && !/(?:%%\s*\{|@\s*\{|<\s*[!/?a-z]|!\[|\$\$)/i.test(source)
    && !/\b(?:url\s*\(|(?:https?|file):\/\/|javascript:|data:[^\s,]*,)/i.test(source)
    // A semicolon may be label text. Mermaid's parsed graph enforces the
    // link, callback and style restrictions regardless of statement layout.
    && !/^\s*(?:click|linkStyle|classDef|style|links?|properties|details)\s+/im.test(source)
}
