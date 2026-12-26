import { measure } from './measure.mjs'
import { time, sourceName, stateName, kindName } from './present.mjs'

// Use only the projection from trace.mjs. Never match calls across logs by
// name, argument, order or ID. Each side is an independently selected turn.
export const measures = [
  ['elapsedMs','Elapsed','整轮用时'],
  ['coveredMs','Covered by calls','调用覆盖'],
  ['uncoveredMs','No paired call','无调用覆盖'],
  ['sumMs','Sum of spans','调用跨度总和'],
  ['excessMs','Double counting','重复计时'],
  ['parallelMs','At least two calls','并行时长'],
  ['longestGapMs','Longest gap','最长空档'],
  ['firstTokenMs','First token','首个词元'],
  ['pairs','Paired calls','已配对调用'],
  ['peak','Peak concurrency','并发峰值']
]

function describeSide(trace, index) {
  if (!Number.isInteger(index) || !trace.turns[index]) throw new RangeError('invalidTurn')
  const t = trace.turns[index], s = measure(t)
  const notes = [trace.warnings,t.warnings].reduce((n,bag) =>
    n + Object.values(bag).reduce((a,b)=>a+b,0),0)
  const groups = new Map()
  if (s) for (const c of t.calls) {
    const group = groups.get(c.kind) ?? {count:0, sumMs:0}
    group.count++
    group.sumMs += c.end - c.start
    groups.set(c.kind,group)
  }
  const values = {
    elapsedMs:s ? t.ms : null,
    coveredMs:s?.coveredMs ?? null, uncoveredMs:s?.uncoveredMs ?? null,
    sumMs:s?.sumMs ?? null, excessMs:s?.excessMs ?? null,
    parallelMs:s?.parallelMs ?? null, peak:s?.peak ?? null,
    pairs:t.calls.length, firstTokenMs:s ? t.firstTokenMs : null,
    longestGapMs:s ? (s.longestGap ? s.longestGap.end-s.longestGap.start : 0) : null
  }
  return {source:trace.source, number:index+1, state:t.state, notes, values, groups,
    segments:s?.segments ?? null, reportedMs:t.reportedMs, observedMs:t.observedMs}
}

export function compareTurns(traceA, indexA, traceB, indexB) {
  const a = describeSide(traceA,indexA), b = describeSide(traceB,indexB)
  const available = a.segments !== null && b.segments !== null
  const same = traceA === traceB && indexA === indexB
  const caution = same || a.source !== b.source || [a,b].some(s => s.state !== 'complete' || s.notes)
  const status = !available ? 'unplaced' : caution ? 'observed' : 'complete'
  const delta = {}
  for (const [field] of measures) {
    const left = a.values[field], right = b.values[field]
    delta[field] = !available || left == null || right == null ? null : right-left
  }
  const categories = []
  if (available) for (const kind of new Set([...a.groups.keys(),...b.groups.keys()])) {
    const first = a.groups.get(kind) ?? {count:0,sumMs:0}
    const second = b.groups.get(kind) ?? {count:0,sumMs:0}
    categories.push({kind,first,second,change:second.sumMs-first.sumMs})
  }
  categories.sort((x,y)=>Math.abs(y.change)-Math.abs(x.change))
  return {a,b,same,status,delta,categories}
}

export function shownValue(field,value,zh,change=false) {
  if (value == null) return '—'
  const sign = value < 0 ? '−' : value > 0 && change ? '+' : ''
  const size = Math.abs(value)
  return sign + (field.endsWith('Ms') ? time(size,zh) : String(size))
}

export function comparisonTitle(report,zh) {
  const {status,delta,same} = report
  if (status === 'unplaced') return zh ? '时间戳冲突，无法可靠对比' : 'Conflicting timestamps prevent comparison'
  if (same) return zh ? '两侧选中了同一轮' : 'Both sides show the same turn'
  const n = delta.elapsedMs
  const lead = status === 'complete' ? (zh?'整轮用时':'Elapsed time') : (zh?'已观察到的时长':'Observed duration')
  if (!n) return lead + (zh?'相同':' is unchanged')
  return lead + (n<0 ? (zh?'减少 ':' fell by ') : (zh?'增加 ':' rose by ')) + time(Math.abs(n),zh)
}

export function comparisonNotes(report,zh) {
  const {a,b,status,same} = report
  const lines = []
  if (status === 'unplaced') lines.push(zh ?
    '事件时间与轮次边界不可靠。请另选一轮，未计算差值。' :
    'The timeline cannot be placed reliably. Pick another turn. Changes are withheld.')
  if (same) lines.push(zh?'可切换其中一侧的轮次或文件。':'Choose another turn or file on either side.')
  if (a.source !== b.source) lines.push(zh?'两个客户端记录轮次边界的方式不同。':'The clients can record different turn boundaries.')
  if ([a,b].some(s=>s.state!=='complete')) lines.push(zh?
    '至少一轮没有正常结束标记，时间只算到最后记录。':'At least one turn has no normal finish. Durations stop at the last observed event.')
  if (a.notes || b.notes) lines.push(zh?
    `数据提示数量为 A ${a.notes} 项，B ${b.notes} 项。缺失或异常记录可能影响数值。` :
    `Data notes for A and B total ${a.notes} and ${b.notes} respectively. Missing or inconsistent events may affect the measurements.`)
  return lines
}

// Markdown renders aggregates and generic categories only. Per-call positions,
// raw spans, arguments and user-controlled names are intentionally excluded.
export function comparisonSummary(report,zh=false,demo=false) {
  const l = (en,cn)=>zh?cn:en
  const {a,b,delta,categories}=report
  const lines = ['## Waitscope · '+comparisonTitle(report,zh),'']
  if (demo) lines.push(l('Synthetic example','合成示例'),'')
  for (const [letter,s] of [['A',a],['B',b]]) {
    lines.push('- '+letter+' · '+sourceName(s.source)+' · '+(zh?'第 '+s.number+' 轮':'Turn '+s.number)+' · '+stateName(s.state,zh))
  }
  lines.push('',...comparisonNotes(report,zh),'',
    l('| Metric | A | B | B − A |','| 指标 | A | B | B − A |'),'| --- | ---: | ---: | ---: |')
  for (const [k,en,cn] of measures) {
    lines.push('| '+[l(en,cn),shownValue(k,a.values[k],zh),shownValue(k,b.values[k],zh),
      shownValue(k,delta[k],zh,true)].join(' | ')+' |')
  }
  if (categories.length) {
    lines.push('',l('| Category | Calls (A → B) | A sum | B sum | B − A |','| 类型 | 次数（A → B） | A 跨度总和 | B 跨度总和 | B − A |'),'| --- | ---: | ---: | ---: | ---: |')
    for (const g of categories) lines.push('| '+[kindName(g.kind,zh),g.first.count+' → '+g.second.count,time(g.first.sumMs,zh),
      time(g.second.sumMs,zh),shownValue('sumMs',g.change,zh,true)].join(' | ')+' |')
  }
  lines.push('',l('Each millisecond counts once in coverage. Category sums can overlap. No causal attribution.',
    '覆盖时间按并集合并。各类调用的跨度可能重叠，无法从日志直接判断用时变化的原因。'))
  return lines.join('\n')+'\n'
}
