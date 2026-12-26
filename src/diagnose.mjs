import { longestCall } from './measure.mjs'

// The four disjoint totals reconcile to elapsed time. A turn without
// positive spans has no first/last call, so it has no such partition.
export function phaseTotals(stats) {
  if (!stats?.coveredMs) return null
  let beforeMs = 0, betweenMs = 0, afterMs = 0, gaps = 0, largest = null
  for (const gap of stats.segments) {
    if (gap.count) continue
    const length = gap.end - gap.start
    if (!gap.start) beforeMs = length
    else if (gap.end === stats.segments.at(-1).end) afterMs = length
    else {
      betweenMs += length
      gaps++
      if (!largest || length > largest.end-largest.start) largest = gap
    }
  }
  return { beforeMs, coveredMs:stats.coveredMs, betweenMs, afterMs, gaps, largest }
}

// All half-trims in one pass over the original sweep. Each solo interval
// can influence only one call. A simultaneous trim of several calls would
// be a different experiment and cannot be inferred by summing these scores.
export function rankHalves(turn, stats) {
  if (!stats?.coveredMs) return {best:null, longest:null, ties:0}
  const rows = turn.calls.map((c,index) => {
    const spanMs = c.end - c.start
    return { index, kind:c.kind, spanMs, wallMs:c.wallMs??null, cutMs:Math.round(spanMs/2), freedMs:0 }
  })
  for (const seg of stats.segments) {
    if (seg.only == null) continue
    const row=rows[seg.only]
    const from=turn.calls[seg.only].end-row.cutMs
    row.freedMs+=Math.max(0,seg.end-Math.max(seg.start,from))
  }
  const longest = rows[longestCall(turn)]
  let best = longest, ties = 0
  for(const row of rows) {
    if (row.freedMs > best.freedMs) { best=row; ties=1 }
    else if (row.freedMs === best.freedMs && row.spanMs) ties++
  }
  return {best, longest, ties}
}

const incomplete = ['missingStart','missingId','pending','orphan','reversed','outside','duplicate','outOfOrder']
export function diagnoseTurn(turn, stats, traceNotes={}) {
  if (!stats) return {type:'clock'}
  if (turn.state !== 'complete') return {type:'partial'}
  if (incomplete.some(key=>turn.warnings[key]) ||
      ['invalidJson','longLine','timestamp'].some(key=>traceNotes[key])) return {type:'quality'}
  if (!turn.ms) return {type:'instant'}
  const parts=phaseTotals(stats)
  if (!parts) return {type:'empty',totalMs:turn.ms,firstTokenMs:turn.firstTokenMs}
  const {best,longest,ties}=rankHalves(turn,stats)
  const info = {parts,best,longest,ties,totalMs:turn.ms,uncoveredMs:stats.uncoveredMs}
  if (stats.uncoveredMs > stats.coveredMs) {
    const high=Math.max(parts.beforeMs,parts.betweenMs,parts.afterMs)
    if ([parts.beforeMs,parts.betweenMs,parts.afterMs].filter(x=>x===high).length>1)
      return {...info,type:'gaps',high}
    if (parts.afterMs===high) {
      const start=turn.ms-parts.afterMs
      const marker=turn.finalAnswerMs
      const toAnswerMs=Number.isSafeInteger(marker)&&marker>=start&&marker<=turn.ms ? marker-start : null
      return {...info,type:'after',focus:{start,end:turn.ms},toAnswerMs}
    }
    if (parts.beforeMs===high) {
      const first=turn.firstTokenMs
      return {...info,type:'before',focus:{start:0,end:high},firstTokenMs:Number.isSafeInteger(first)&&first>=0&&first<=high?first:null}
    }
    const {start,end}=parts.largest
    return {...info,type:'between',focus:{start,end}}
  }
  if (!best.freedMs) return {...info,type:'overlap'}
  return {...info,type:'tool'}
}
