import * as primitives from '@deepseek-ai/dsh-client-ui-primitives'
import artwork from './artwork.json'

/** D43: the host owns filename rules. Only bundled geometry enters the SVG;
 * neither the path nor the application's icon is a markup source. */
export function fileArtwork(path: string, small: boolean) {
  if (!path || typeof primitives.classifyFileType !== 'function') return null
  const type = primitives.classifyFileType(path)
  if (!Object.hasOwn(artwork, type)) return null
  const { tone, mark } = artwork[type as keyof typeof artwork]
  const size = small ? 20 : 32
  return {
    key: `${type}-${size}`,
    color: `var(--dsh-claude-file-${tone})`,
    svg: `<svg viewBox="0 0 36 40" width="${size}" height="${small ? size : 36}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${small ? 2.2 : 1.7}" aria-hidden="true">
      <path d="M8 2h13l11 11v20a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Z" fill="currentColor" fill-opacity=".065"/>
      <path d="M21 2v7a4 4 0 0 0 4 4h7" fill="currentColor" fill-opacity=".13"/>
      <g transform="translate(18 24) scale(${small ? 1.08 : 1}) translate(-10 -9)" stroke-width="${small ? 2.15 : 1.95}">${mark}</g>
    </svg>`,
  }
}
