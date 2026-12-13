import { motionMs, motionValue } from '../../shared/motion'

// The order is the host's regular symbol artwork (D3). A replacement with a
// different structure keeps its own <use> and moves as one glyph.
const shapes = {
  sparkle: 'path path path', queue: 'path path path',
  think: 'path path path', search: 'path path', browse: 'path path path', api: 'path path',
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
const wave = (t: number) => (1 - Math.cos(turn * t)) / 2
function peak(t: number, centre: number, radius: number) {
  const distance = Math.abs((t - centre + 1.5) % 1 - 0.5)
  return distance >= radius ? 0 : 1 - wave(distance / (2 * radius))
}
function ramp(t: number, start: number, end: number) {
  const fraction = Math.max(0, Math.min(1, (t - start) / (end - start)))
  return fraction * fraction * (3 - 2 * fraction)
}

// Every displacement tends to zero with the same envelope, including a
// partial cycle at completion. Sample once per loop creation, never per paint.
const strength = 'var(--dsh-claude-process-strength)'
const offset = (n: number, unit = '') => `${strength} * ${Number(n.toFixed(4))}${unit}`
const dim = (amount: number) => `calc(1 - ${offset(amount)})`
const rotate = (angle: number) => `rotate(calc(${offset(angle, 'deg')}))`
const translate = (x: number, y: number) => `translate(calc(${offset(x, 'px')}), calc(${offset(y, 'px')}))`
const distances = {
  search: motionValue('--dsh-claude-distance-process-search'),
  edit: motionValue('--dsh-claude-distance-process-edit'),
  inject: motionValue('--dsh-claude-distance-process-inject'),
}
const travel = (glyph: keyof typeof distances) => Number.parseFloat(distances[glyph]) * 16 / 14
const periods = {
  'process-think': motionMs('--dsh-claude-period-process-think'),
  'process-draw': motionMs('--dsh-claude-period-process-draw'),
  'process-check': motionMs('--dsh-claude-period-process-check'),
  'process-output': motionMs('--dsh-claude-period-process-output'),
  'process-globe': motionMs('--dsh-claude-period-process-globe'),
  'process-agent': motionMs('--dsh-claude-period-process-agent'),
  'process-sweep': motionMs('--dsh-claude-period-process-sweep'),
}

export function playStrokes(svg: SVGSVGElement, glyph: Glyph | null, operation: string) {
  const animations: Animation[] = []
  const parts = Array.from(svg.children) as SVGElement[]
  function loop(part: SVGElement, period: keyof typeof periods, sample: (t: number) => Keyframe, origin = 'center') {
    const duration = periods[period]
    part.style.transformOrigin = origin
    const frames = Array.from({ length: 41 }, (_, i) => sample(i / 40))
    animations.push(part.animate(frames, { duration, iterations: Infinity }))
  }
  function draw(index: number, period: keyof typeof periods, start: number, end: number, depth: number, fade: number, pen = false) {
    const part = parts[index]
    part.style.transformBox = 'fill-box'
    loop(part, period, t => {
      const rest = 1 - ramp(t, start, end) * (1 - (glyph === 'api' ? ramp(t, 0.8, 0.98) : ramp(t, 0.84, 1)))
      return { transform: `${pen ? 'scale' : 'scaleX'}(${dim(rest * depth)})`, opacity: dim(rest * fade) }
    }, pen ? 'left bottom' : 'left center')
  }
  switch (glyph) {
    case null:
      loop(svg, 'process-sweep', t => ({ transform: translate(0, -wave(t)), opacity: dim(0.4 * wave(t)) }))
      break
    case 'sparkle':
      parts.forEach((part, i) => loop(part, 'process-sweep', t => ({ opacity: dim(0.65 * wave(t - i / 3)) })))
      break
    case 'think':
      loop(parts[0], 'process-think', t => ({ transform: rotate(21 * Math.sin(turn * t)) }))
      loop(parts[1], 'process-think', t => ({ transform: rotate(-16 * Math.cos(turn * t)) }))
      loop(parts[2], 'process-think', t => ({ opacity: dim(0.25 * wave(t)) }))
      break
    case 'search': {
      const radius = travel('search')
      for (const part of parts) loop(part, 'process-sweep', t => {
        const x = Math.sin(turn * t)
        return { transform: `${translate(radius * x, -1.1 * radius * wave(t))} ${rotate(6 * x)}` }
      })
      break
    }
    case 'queue':
    case 'browse':
      draw(0, 'process-sweep', 0, 0.36, 0.6, 0.5)
      draw(1, 'process-sweep', 0.2, 0.58, 0.6, 0.5)
      break
    case 'api':
      draw(1, 'process-output', 0, 0.42, 0.75, 0.85)
      break
    case 'edit': {
      if (operation === 'write') {
        draw(1, 'process-draw', 0.08, 0.68, 0.7, 0.55, true)
        break
      }
      const distance = travel('edit')
      loop(parts[1], 'process-sweep', t => {
        const x = 0.6 * distance * Math.sin(2 * turn * t)
        return { transform: translate(x, -x + 0.3 * distance * Math.sin(3 * turn * t)) }
      })
      break
    }
    case 'checklist':
      if (operation === 'todo_write') {
        for (const [index, start] of [[0, 0.04], [2, 0.48]]) {
          const mark = parts[index]
          // Non-scaling strokes ignore the unit pathLength used by the dash.
          mark.removeAttribute('vector-effect')
          mark.setAttribute('stroke-width', '1.143')
          mark.setAttribute('pathLength', '1')
          mark.setAttribute('stroke-dasharray', '1 1')
          loop(mark, 'process-check', t => ({
            strokeDashoffset: `calc(${offset(0.75 * (ramp(t, start, start + 0.06) - ramp(t, start + 0.06, start + 0.36)))})`,
            opacity: dim(0.5 * peak(t, start + 0.04, 0.06)),
          }))
          loop(parts[index + 1], 'process-check', t => ({ opacity: dim(0.3 * peak(t, start + 0.2, 0.18)) }))
        }
        break
      }
      // Task output uses a framed terminal on newer hosts. Scan the two
      // strokes inside that frame in the same order as the checklist rows.
    case 'terminal': {
      const peaks = glyph === 'terminal' ? [0.25, 0.58] : [0.22, 0.25, 0.55, 0.58]
      parts.slice(-peaks.length).forEach((part, i) => loop(part, 'process-output', t => ({ opacity: dim(0.65 * (1 - peak(t, peaks[i], 0.3))) })))
      break
    }
    case 'context-injection': {
      const distance = travel('inject')
      for (const part of parts.slice(1, 3)) loop(part, 'process-draw', t => ({
        transform: translate(0, distance * (ramp(t, 0, 0.55) - 1.5 * ramp(t, 0.72, 0.8) + 0.5 * ramp(t, 0.8, 1))),
        opacity: dim(0.75 * ramp(t, 0.42, 0.62) * (1 - ramp(t, 0.8, 1))),
      }))
      loop(parts[3], 'process-draw', t => ({ transform: `scaleX(${dim(-0.14 * peak(t, 0.6, 0.16))})` }))
      break
    }
    case 'globe':
      // The meridians are 20.93° off centre. Stop short of zero width so
      // the near edge never becomes a single vertical bar.
      parts.slice(2).forEach((part, i) => loop(part, 'process-globe', t => {
        const angle = offset((i ? -18 : 18) * Math.sin(turn * t), 'deg')
        return { transform: `scaleX(calc(sin(max(5deg, 20.93deg + ${angle})) / sin(20.93deg)))` }
      }))
      break
    case 'agents':
      parts.forEach((part, i) => loop(part, 'process-agent', t => ({ opacity: dim(0.7 * (1 - peak(t, i < 4 ? 0.15 : i === 4 ? 0.45 : 0.75, 0.3))) })))
      break
  }
  return animations
}
