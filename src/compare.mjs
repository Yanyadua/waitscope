import { phaseTotals } from './diagnose.mjs'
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
  const parts=phaseTotals(s)
  const answerDelay=parts&&t.finalAnswerMs!=null?t.finalAnswerMs-(t.ms-parts.afterMs):null
  return {source:trace.source, number:index+1, state:t.state, notes, values, groups, parts, answerDelay,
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

// A and B use the same exhaustive partition. Compare additive contributions,
// never category sums (which overlap) or unlike client boundaries.
const components=[
  ['beforeMs','Time before the first call','首次调用前'],
  ['coveredMs','Tool coverage','工具覆盖'],
  ['betweenMs','Time between calls','调用之间'],
  ['afterMs','Time after the last result','末次返回后']
]
export function phaseChanges(report) {
  const {a,b,status}=report
  if (status!=='complete'||!a.parts||!b.parts) return []
  return components.map(([key,en,cn])=>({
    key,en,cn,left:a.parts[key],right:b.parts[key],change:b.parts[key]-a.parts[key]
  }))
}

export function explainChanges(report,zh) {
  const l=(en,cn)=>zh?cn:en
  const list=phaseChanges(report)
  if (!list.length) return null
  const f=ms=>time(Math.abs(ms),zh)
  const delta=report.delta.elapsedMs
  const ranked=list.slice().sort((x,y)=>Math.abs(y.change)-Math.abs(x.change))
  const main=delta===0?ranked[0]:ranked.find(x=>Math.sign(x.change)===Math.sign(delta))
  if (main.change===0) return {focus:null,
    why:l('The four duration totals match. The order of calls may still differ.',
      '四段时长都一样，调用顺序仍可能不同。'),
    next:l('Compare the individual timelines if the two tasks behaved differently.',
      '如果两轮体验不同，打开单轮时间轴检查调用顺序。')}
  const label=x=>l(x.en,x.cn)
  const moved=x=>l(`${label(x)} ${x.change>0?'rose':'fell'} by ${f(x.change)}`,
    `${label(x)}${x.change>0?'增加':'减少'} ${f(x.change)}`)
  const aligned=ranked.filter(r=>r.change*main.change>0)
  const opposed=ranked.filter(r=>r.change*main.change<0)
  const join=items=>items.map(moved).join(l('. ','，'))
  let why=join(aligned)
  if (opposed.length) {
    why+=l('. ','，但')+join(opposed)
    if (!delta) why+=l('. These changes cancel out','，各项变化相互抵消')
    else if (!zh) why+=delta<0?', offsetting some of the decrease':', offsetting some of the increase'
  }
  why+=l('.','。')
  let next
  switch (main.key) {
    case 'beforeMs':
      next=l('Hold the model and task fixed. Compare context size and the time to first token on repeated runs.',
        '固定模型和任务，检查两次输入的上下文规模，并复测首个词元时间。');break
    case 'betweenMs':
      next=l('Check whether one run added round trips or returned longer intermediate results. Compare its longest internal gap.',
        '检查是否多了一轮工具往返，或中间返回内容变长。比较两轮调用间最长的空档。');break
    case 'afterMs': {
      const {a,b}=report
      if (a.answerDelay!=null&&b.answerDelay!=null) {
        const closeA=a.parts.afterMs-a.answerDelay
        const closeB=b.parts.afterMs-b.answerDelay
        why+=l(` Last result to final reply record took ${f(a.answerDelay)} → ${f(b.answerDelay)}. From there to completion took ${f(closeA)} → ${f(closeB)}.`,
          `末次返回到最终回复记录用时 ${f(a.answerDelay)} → ${f(b.answerDelay)}，此后到结束用时 ${f(closeA)} → ${f(closeB)}。`)
        if (Math.abs(closeB-closeA)>Math.abs(b.answerDelay-a.answerDelay)) {
          next=l('Most of the change came after the reply record. Check the client’s completion events and repeat under the same conditions.',
            '变化主要出现在最终回复记录之后。先核对客户端结束流程，再用相同条件复测。')
          break
        }
      }
      next=l('Keep task and model fixed, vary only the requested reply length and compare this interval over several runs.',
        '固定任务和模型，只改变要求的答复长度，重复几轮比较末次返回后的时长。');break
    }
    default:
      next=report.delta.sumMs*main.change<0 ?
        l('Check which calls overlap in the two timelines. Repeat the same task to verify whether the overlap persists.',
          '两轮的调用总跨度和覆盖变化方向相反。对照哪些调用发生重叠，复测同一任务，看重叠能否稳定出现。') :
        l('Check the single-turn views for isolated calls and changes in concurrency. Repeat under the same conditions.',
          '打开单轮时间轴，核对哪些调用独占了时间、哪些改为并行，再用相同条件复测。')
  }
  return {focus:main.key,why,next}
}

// Markdown renders aggregates and generic categories only. Per-call positions,
// raw spans, arguments and user-controlled names are intentionally excluded.
export function comparisonSummary(report,zh=false,demo=false) {
  const l = (en,cn)=>zh?cn:en
  const {a,b,delta,categories}=report
  const lines = ['## Waitscope · '+comparisonTitle(report,zh),'']
  const finding=explainChanges(report,zh)
  if (finding) lines.push(finding.why,'',finding.next,'')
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
  const phases=phaseChanges(report)
  if (phases.length) {
    lines.push('',l('| Phase | A | B | B − A |','| 阶段 | A | B | B − A |'),'| --- | ---: | ---: | ---: |')
    for (const r of phases) lines.push('| '+[l(r.en,r.cn),time(r.left,zh),time(r.right,zh),shownValue(r.key,r.change,zh,true)].join(' | ')+' |')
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
