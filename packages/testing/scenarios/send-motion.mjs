/** D92: measure the path painted between pins, including the handoff from
 * the flying copy to the row. Missing samples cannot establish a stop. */
export function sampleTiming(frames) {
  const intervals = frames.slice(1).map((frame, index) => frame.t - frames[index].t).sort((a, b) => a - b)
  const cadence = intervals[Math.floor(intervals.length / 2)]
  const gaps = intervals.filter(dt => dt > 1.5 * cadence)
  return { cadence, gaps: gaps.length, longest: intervals.at(-1) }
}

/** Speeds are upward pixels per second. Successive speeds belong at the
 * midpoints of their intervals, even when those intervals differ. */
export function readMotion(frames, position, cadence, tolerance) {
  const points = frames.map(frame => ({ t: frame.t, y: position(frame) }))
  const end = points.findLast(point => point.y != null)
  if (!end) return null
  let highest = Infinity
  let reverse = 0
  let peak = 0
  let speedChange = 0
  let acceleration = 0
  let accelerationChange = 0
  let previous = null
  let still = null
  let pauseMs = 0
  let remaining = 0
  const seconds = cadence / 1000
  for (const [index, point] of points.entries()) {
    const before = points[index - 1]
    if (point.y != null) {
      highest = Math.min(highest, point.y)
      reverse = Math.max(reverse, point.y - highest)
    }
    const dt = point.t - before?.t
    if (point.y == null || before?.y == null || dt < cadence / 2 || dt > 1.5 * cadence) {
      previous = still = null
      continue
    }
    const speed = (before.y - point.y) * 1000 / dt
    // Only a restart counts. Leading pending frames and the subpixel tail of
    // an easing have no appreciable travel on both sides of a standstill.
    if (peak * seconds <= tolerance && speed * seconds <= tolerance) continue
    peak = Math.max(peak, speed)
    if (Math.abs(speed) * seconds <= tolerance / 2) still ??= before
    else {
      if (still && before.t - still.t > 1.5 * cadence && speed > 0) {
        pauseMs = Math.max(pauseMs, before.t - still.t)
        remaining = Math.max(remaining, before.y - end.y)
      }
      still = null
    }
    const t = (point.t + before.t) / 2
    const a = previous && (speed - previous.speed) * 1000 / (t - previous.t)
    if (previous) {
      speedChange = Math.max(speedChange, Math.abs(speed - previous.speed))
      acceleration = Math.max(acceleration, Math.abs(a))
      if (previous.a !== null) accelerationChange = Math.max(accelerationChange, Math.abs(a - previous.a))
    }
    previous = { t, speed, a }
  }
  // Losing half the observed peak speed in a refresh, or reversing that
  // acceleration in the next, is a visible break. Each difference doubles
  // the rounding allowance of the measured displacement (D118).
  const budget = peak * seconds / 2 + 2 * tolerance
  const continuous = acceleration * seconds ** 2 <= budget && accelerationChange * seconds ** 2 <= 2 * budget
  return { peak, speedChange, acceleration, accelerationChange, reverse, pauseMs, remaining, continuous }
}
