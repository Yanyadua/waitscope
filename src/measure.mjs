// Sweep start/end boundaries once. Durations are integer milliseconds. Spans
// are half-open, so a call ending at the next call's start never overlaps it.
export function measure(turn) {
  if (turn.timing !== 'events') return null
  const edges = []
  const solo = turn.calls.map(() => 0)
  let sumMs = 0
  for (const [i, { start, end }] of turn.calls.entries()) {
    if (end <= start) continue
    edges.push([start, i, 1], [end, i, -1])
    sumMs += end - start
  }
  edges.sort((a, b) => a[0] - b[0] || a[2] - b[2])

  const active = new Set()
  const segments = []
  let coveredMs = 0, parallelMs = 0, peak = 0, last = 0, longestGap = null
  function account(end) {
    if (end === last) return
    const count = active.size
    const only = count === 1 ? active.values().next().value : null
    const segment = { start: last, end, count, only }
    segments.push(segment)
    const length = end - last
    if (only !== null) solo[only] += length
    if (count > 0) coveredMs += length
    if (count > 1) parallelMs += length
    if (!count && (!longestGap || length > longestGap.end - longestGap.start)) {
      longestGap = segment
    }
    peak = Math.max(peak, count)
    last = end
  }
  for (const [time, index, change] of edges) {
    account(time)
    if (change > 0) active.add(index)
    else active.delete(index)
  }
  account(turn.ms)
  return {
    sumMs, coveredMs, parallelMs, peak, solo, segments, longestGap,
    uncoveredMs: turn.ms - coveredMs,
    excessMs: sumMs - coveredMs
  }
}

// Keep every other interval fixed. Only parts of the removed tail that were
// previously covered by this call alone can change the union.
export function shorten(turn, stats, index, percent) {
  if (!stats || !turn.calls[index] || !Number.isInteger(percent) || percent < 0 || percent > 100) {
    throw new RangeError('invalidScenario')
  }
  const call = turn.calls[index]
  const cutMs = Math.round((call.end - call.start) * percent / 100)
  const newEnd = call.end - cutMs
  const released = []
  let freedMs = 0
  for (const s of stats.segments) {
    if (s.only !== index || s.end <= newEnd) continue
    const start = Math.max(s.start, newEnd)
    released.push({ start, end: s.end })
    freedMs += s.end - start
  }
  return { newEnd, cutMs, freedMs, maskedMs: cutMs - freedMs, afterMs: stats.coveredMs - freedMs, released }
}

export function longestCall(turn) {
  let longest = -1, length = 0
  if (turn.timing === 'events') {
    turn.calls.forEach((c, i) => {
      if (c.end - c.start > length) {
        longest = i
        length = c.end - c.start
      }
    })
  }
  return longest
}

export function defaultTurn(trace) {
  let index = 0, best = -1
  // Prefer a measurable call, then a usable clock, then elapsed time.
  trace.turns.forEach((t, i) => {
    const tier = longestCall(t) >= 0 ? 2 : Number(t.timing === 'events')
    const score = tier * 1e12 + t.ms
    if (score >= best) {
      index = i
      best = score
    }
  })
  return index
}
