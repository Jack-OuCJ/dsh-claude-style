import type { MascotSheet } from './mascot-player'

export interface PreviewSpec {
  readonly sheet: MascotSheet
  readonly frameMs: number
  readonly gutter: number
  readonly cellPx: number
}

export function frameTranslate(spec: PreviewSpec, frame: number) {
  const columns = spec.sheet.columns ?? 8
  const cellW = spec.sheet.box[2] + spec.gutter * 2
  const cellH = spec.sheet.box[3] + spec.gutter * 2
  const x = -((frame % columns) * cellW + spec.gutter) * spec.cellPx
  const y = -(Math.floor(frame / columns) * cellH + spec.gutter) * spec.cellPx
  return `translate(${x}px, ${y}px)`
}

export function animatePreview(strip: HTMLElement, spec: PreviewSpec, alternate = false) {
  const { frames, durs } = spec.sheet
  const duration = durs === undefined ? frames * spec.frameMs : durs.reduce((sum, ms) => sum + ms, 0)
  const keyframes: Keyframe[] = []
  let elapsed = 0
  for (let frame = 0; frame < frames; frame++) {
    keyframes.push({ offset: durs === undefined ? frame / frames : elapsed / duration, transform: frameTranslate(spec, frame), easing: 'steps(1)' })
    if (durs !== undefined) elapsed += durs[frame]
  }
  keyframes.push({ offset: 1, transform: frameTranslate(spec, alternate ? frames - 1 : 0) })
  return strip.animate(keyframes, { duration, iterations: Infinity, direction: alternate ? 'alternate' : 'normal', fill: 'forwards' })
}
