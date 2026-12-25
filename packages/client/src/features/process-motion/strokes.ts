import { motionEase, motionMs, motionValue } from '../../shared/motion'

// The order is the host's regular symbol artwork (D3). A replacement with a
// different structure keeps its own <use> and moves as one glyph.
const shapes = {
  sparkle: 'path path path', queue: 'path path path',
  think: 'path path path', search: 'path path', browse: 'path path path',
  edit: 'path path', checklist: 'path path path path', 'context-injection': 'path path path path',
  globe: 'path path path path', agents: 'rect path circle circle path path path', terminal: 'rect path path',
}
type Glyph = keyof typeof shapes

export function artwork(id: string) {
  if (!id.startsWith('dsw-icon-')) return null
  const symbol = document.getElementById(id)
  if (!(symbol instanceof SVGSymbolElement)) return null
  const glyph = id === 'dsw-icon-sparkle-regular' ? 'sparkle' : /^dsw-icon-(.+)-outline-regular$/.exec(id)?.[1]
  const parts = Array.from(symbol.children)
  const known = glyph && Object.hasOwn(shapes, glyph)
    && parts.every(part => !part.id && !part.childElementCount)
    && parts.map(part => part.localName).join(' ') === shapes[glyph as Glyph]
  return { symbol, name: known ? glyph as Glyph : null }
}

/** A <use> exposes no individual strokes. Only a live row gets a local copy;
 * the host sprite, including other instances of this very glyph, stays intact. */
export function copyIcon(symbol: SVGSymbolElement, animate: boolean) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('aria-hidden', 'true')
  if (!animate) {
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
    use.setAttribute('href', `#${symbol.id}`)
    svg.append(use)
    return svg
  }
  for (const name of ['viewBox', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'] as const) {
    const value = symbol.getAttribute(name)
    if (value !== null) svg.setAttribute(name, value)
  }
  for (const part of symbol.children) svg.append(part.cloneNode(true))
  return svg
}

const turn = 2 * Math.PI
function peak(t: number, centre: number, radius: number) {
  const distance = Math.abs((t - centre + 1.5) % 1 - 0.5)
  return distance >= radius ? 0 : (1 + Math.cos(Math.PI * distance / radius)) / 2
}
function ramp(t: number, start: number, end: number) {
  const fraction = Math.max(0, Math.min(1, (t - start) / (end - start)))
  return fraction * fraction * (3 - 2 * fraction)
}

// WAAPI resolves the inherited envelope even while paused for handover. Keep
// the neutral value of each property at strength zero (D9, D40).
const strength = 'var(--dsh-claude-process-strength)'
const offset = (n: number, unit = '') => `${strength} * ${Number(n.toFixed(4))}${unit}`
const dim = (amount: number) => `calc(1 - ${offset(amount)})`
const rotate = (angle: number) => `rotate(calc(${offset(angle, 'deg')}))`
const translate = (x: number, y: number) => `translate(calc(${offset(x, 'px')}), calc(${offset(y, 'px')}))`
const scale = (x: number, y = x) => `scale(${dim(1 - x)}, ${dim(1 - y)})`
const ease = motionEase('--dsh-claude-ease-status-title')
const pulse = Number(motionValue('--dsh-claude-scale-process-think'))
const shrink = scale(Number(motionValue('--dsh-claude-scale-process-sparkle')))
const stretch = scale(Number(motionValue('--dsh-claude-scale-process-tray')), 1)
const jump = scale(Number(motionValue('--dsh-claude-scale-process-jump-x')), Number(motionValue('--dsh-claude-scale-process-jump-y')))
const land = scale(Number(motionValue('--dsh-claude-scale-process-land-x')), Number(motionValue('--dsh-claude-scale-process-land-y')))
const distances = {
  search: motionValue('--dsh-claude-distance-process-search'),
  edit: motionValue('--dsh-claude-distance-process-edit'),
  read: motionValue('--dsh-claude-distance-process-read'),
  output: motionValue('--dsh-claude-distance-process-output'),
  agent: motionValue('--dsh-claude-distance-process-agent'),
  inject: motionValue('--dsh-claude-distance-process-inject'),
  bounce: motionValue('--dsh-claude-distance-process-bounce'),
}
const distance = (name: keyof typeof distances) => Number.parseFloat(distances[name])
const periods = {
  think: motionMs('--dsh-claude-period-process-think'),
  search: motionMs('--dsh-claude-period-process-search'),
  scroll: motionMs('--dsh-claude-period-process-scroll'),
  write: motionMs('--dsh-claude-period-process-write'),
  edit: motionMs('--dsh-claude-period-process-edit'),
  command: motionMs('--dsh-claude-period-process-command'),
  globe: motionMs('--dsh-claude-period-process-globe'),
  check: motionMs('--dsh-claude-period-process-check'),
  agent: motionMs('--dsh-claude-period-process-agent'),
  team: motionMs('--dsh-claude-period-process-team'),
  sparkle: motionMs('--dsh-claude-period-process-sparkle'),
  inject: motionMs('--dsh-claude-period-process-inject'),
  recall: motionMs('--dsh-claude-period-process-recall'),
  bounce: motionMs('--dsh-claude-period-process-bounce'),
}
const samples = (steps: number, frame: (t: number) => Keyframe) => Array.from({ length: steps + 1 }, (_, i) => frame(i / steps))

function circle(radius: number, steps: number) {
  return samples(steps, t => ({ transform: translate(radius * Math.cos(turn * t), radius * Math.sin(turn * t)) }))
}

function scroll(travel: number, arrival: number) {
  return [
    { transform: translate(0, travel), opacity: dim(1) },
    { transform: translate(0, 0), opacity: 1, offset: arrival },
    { transform: translate(0, 0), opacity: 1, offset: 1 - arrival },
    { transform: translate(0, -travel), opacity: dim(1) },
  ]
}

// Morph the cubic meridians within the host's fixed equator and poles.
// Horizontal scaling would distort the stroke as the curve crosses the axis.
const crossing = samples(16, t => {
  const width = 6.09 * Math.cos(Math.PI * t)
  const control = 8 + 0.568 * width
  const edge = 8 + width
  return { d: `path("M8 14.0889C${control} 14.0889 ${edge} 11.3629 ${edge} 8C${edge} 4.6374 ${control} 1.9114 8 1.9114")` }
})

export function playStrokes(svg: SVGSVGElement, glyph: Glyph | null, operation: string) {
  const animations: Animation[] = []
  const parts = Array.from(svg.children) as SVGElement[]
  function loop(part: SVGElement, duration: number, frames: Keyframe[], options: { origin?: string, linear?: boolean, delay?: number } = {}) {
    if (options.origin) {
      part.style.transformBox = 'fill-box'
      part.style.transformOrigin = options.origin
    }
    animations.push(part.animate(options.linear ? frames : frames.map(frame => ({ ...frame, easing: ease })), {
      duration, iterations: Infinity, delay: options.delay ?? 0, fill: 'both',
    }))
  }
  switch (glyph) {
    case null: {
      svg.setAttribute('viewBox', '0 0 16 16')
      const rest = `${translate(0, 0)} ${scale(1)}`
      loop(parts[0], periods.bounce, [
        { transform: rest },
        { transform: `${translate(0, -distance('bounce'))} ${jump}`, offset: 0.22 },
        { transform: `${translate(0, 0)} ${land}`, offset: 0.42 },
        { transform: rest, offset: 0.56 }, { transform: rest },
      ], { origin: 'center bottom' })
      break
    }
    case 'sparkle': {
      const duration = periods.sparkle
      parts.forEach((part, i) => loop(part, duration, [
        { transform: scale(1), opacity: 1 }, { transform: shrink, opacity: dim(0.45) }, { transform: scale(1), opacity: 1 },
      ], { origin: 'center', delay: -i * duration / 3 }))
      break
    }
    case 'think': {
      const duration = periods.think
      for (const orbit of parts.slice(0, 2)) {
        // The host crops the viewBox by 0.75 on each side; 50% resolves to 7.25.
        orbit.style.transformOrigin = '8px 8px'
        loop(orbit, duration, [{ transform: rotate(0) }, { transform: rotate(90) }], { linear: true })
      }
      loop(parts[2], duration, [1, pulse, 1, pulse, 1].map(size => ({ transform: scale(size) })), { origin: 'center' })
      break
    }
    case 'search': {
      const frames = circle(distance('search'), 8)
      for (const part of parts) loop(part, periods.search, frames, { linear: true })
      break
    }
    case 'queue':
      for (const [index, start, end] of [[0, 0, 0.36], [1, 0.2, 0.58]]) {
        loop(parts[index], periods.recall, samples(40, t => {
          const rest = 1 - ramp(t, start, end) * (1 - ramp(t, 0.84, 1))
          return { transform: `scaleX(${dim(rest * 0.6)})`, opacity: dim(rest * 0.5) }
        }), { origin: 'left center', linear: true })
      }
      break
    case 'browse':
      for (const line of parts.slice(0, 2)) loop(line, periods.scroll, scroll(distance('read'), 0.3))
      break
    case 'edit':
      if (operation === 'write') {
        parts[1].style.transformOrigin = '7.78px 8.24px'
        loop(parts[1], periods.write, [0, -11, 5, -8, 0, 0].map((angle, i) => ({ transform: rotate(angle), offset: i === 5 ? 1 : i * 0.15 })))
      } else loop(parts[1], periods.edit, circle(distance('edit'), 6), { linear: true })
      break
    case 'checklist':
      if (operation === 'todo_write') {
        // Each line is a straight, butt-ended path. Growing it from the left
        // keeps the host's non-scaling stroke and lets a partial line settle.
        for (const [index, start, end] of [[1, 0, 0.3], [3, 0.3, 0.55]]) {
          loop(parts[index], periods.check, [
            { transform: scale(0, 1), opacity: 1, offset: 0 },
            { transform: scale(0, 1), opacity: 1, offset: start },
            { transform: scale(1), opacity: 1, offset: end },
            { transform: scale(1), opacity: 1, offset: 0.82 },
            { transform: scale(1), opacity: dim(1), offset: 0.95 },
            { transform: scale(0, 1), opacity: dim(1) },
          ], { origin: 'left center' })
        }
      } else {
        const peaks = [0.22, 0.25, 0.55, 0.58]
        parts.forEach((part, i) => loop(part, periods.team, samples(40, t => ({ opacity: dim(0.65 * (1 - peak(t, peaks[i], 0.3))) })), { linear: true }))
      }
      break
    case 'terminal':
      if (operation === 'bash') {
        // Paint the stroke itself: a composited opacity loop can retain the
        // entry envelope's initial value even after its computed value changes.
        loop(parts[2], periods.command, [
          { strokeOpacity: 1 }, { strokeOpacity: 1, offset: 0.5 }, { strokeOpacity: dim(1), offset: 0.5 }, { strokeOpacity: dim(1) },
        ], { linear: true })
      } else {
        const frames = scroll(distance('output'), 0.25)
        loop(parts[1], periods.scroll, frames)
        loop(parts[2], periods.scroll, frames, { delay: motionMs('--dsh-claude-duration-process-cursor-delay') })
      }
      break
    case 'context-injection': {
      const drop = distance('inject')
      for (const part of parts.slice(1, 3)) loop(part, periods.inject, [
        { transform: translate(0, -drop), opacity: dim(1) },
        { transform: translate(0, 0), opacity: 1, offset: 0.35 },
        { transform: translate(0, 0), opacity: 1, offset: 0.65 },
        { transform: translate(0, drop / 2), opacity: dim(1), offset: 0.85 },
        { transform: translate(0, -drop), opacity: dim(1) },
      ])
      loop(parts[3], periods.inject, [
        { transform: scale(1) }, { transform: scale(1), offset: 0.72 }, { transform: stretch, offset: 0.82 },
        { transform: scale(1), offset: 0.94 }, { transform: scale(1) },
      ], { origin: 'center' })
      break
    }
    case 'globe': {
      const duration = periods.globe
      parts.slice(2).forEach((part, i) => {
        // Path data cannot contain calc(). Cross-fade only the two changing
        // strokes with their static originals through the same envelope.
        const moving = part.cloneNode() as SVGElement
        part.after(moving)
        part.style.opacity = dim(1)
        moving.style.opacity = strength
        loop(moving, duration, crossing, { linear: true, delay: -i * duration / 2 })
      })
      break
    }
    case 'agents':
      parts.forEach((part, i) => {
        const start = i < 5 ? 0 : 0.4
        loop(part, periods.agent, [
          { transform: translate(0, 0), offset: 0 }, { transform: translate(0, 0), offset: start },
          { transform: translate(0, -distance('agent')), offset: start + 0.15 },
          { transform: translate(0, 0), offset: start + 0.3 }, { transform: translate(0, 0) },
        ])
      })
      break
  }
  return animations
}
