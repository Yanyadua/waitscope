import { measure } from './measure.mjs'
import { phaseTotals } from './diagnose.mjs'
import { time } from './present.mjs'

// Group membership is explicit. Only numbers reach the report. Never score a
// different subset because one of the selected observations was incomplete.
export function turnNumbers(raw, count) {
  if (typeof raw!=='string'||raw.length>4096) throw new Error('numbers')
  const selected=new Set()
  for (const chunk of raw.trim().split(/[,，、\s]+/)) {
    const match=/^([1-9]\d{0,4})(?:-([1-9]\d{0,4}))?$/.exec(chunk)
    if (!match) throw new Error('numbers')
    const lo=Number(match[1]),hi=Number(match[2]??match[1])
    if (hi<lo||hi>count) throw new Error('numbers')
    for (let n=lo;n<=hi;n++) {
      if (selected.has(n)) throw new Error('duplicate')
      selected.add(n)
    }
  }
  if (selected.size<2) throw new Error('few')
  return [...selected]
}

export const trialMetrics=[
  ['elapsedMs','Total time','整轮用时'],
  ['beforeMs','Before first call','首次调用前'],
  ['coveredMs','Tool coverage','工具覆盖'],
  ['betweenMs','Between calls','调用之间'],
  ['afterMs','After last result','末次返回后']
]

function distribution(runs,field) {
  const values=runs.map(t=>t[field]).sort((x,y)=>x-y)
  const mid=Math.floor(values.length/2)
  const median=values.length%2?values[mid]:(values[mid-1]+values[mid])/2
  return {median,min:values[0],max:values.at(-1),values}
}

export function compareTrials(traceA, choicesA, traceB, choicesB) {
  if (traceA.source!==traceB.source) throw new Error('source')
  const a=turnNumbers(choicesA,traceA.turns.length)
  const b=turnNumbers(choicesB,traceB.turns.length)
  if (traceA===traceB && new Set([...a,...b]).size<a.length+b.length) throw new Error('duplicate')
  const signatures=new Set()
  function group(trace,numbers) {
    if (Object.keys(trace.warnings).length) throw new Error('quality')
    return numbers.map(n=>{
      const turn=trace.turns[n-1]
      if (turn.state!=='complete'||Object.keys(turn.warnings).length) throw new Error('quality')
      const parts=phaseTotals(measure(turn))
      if (!parts) throw new Error('quality')
      const counts=new Map()
      for (const c of turn.calls) counts.set(c.kind,(counts.get(c.kind)??0)+1)
      signatures.add(JSON.stringify([...counts].sort()))
      return {elapsedMs:turn.ms,...parts}
    })
  }
  const groups=[group(traceA,a),group(traceB,b)]
  // Medians across columns can come from different runs. Do not sum their
  // differences or claim one explains the change in the median turn.
  const rows=trialMetrics.map(([key,en,cn])=>{
    const [left,right]=groups.map(g=>distribution(g,key))
    return {key,en,cn,left,right,change:right.median-left.median}
  })
  return {countA:a.length,countB:b.length,sameTools:signatures.size===1,rows}
}

export function trialFinding(report,key,zh=false) {
  const l=(en,cn)=>zh?cn:en, f=ms=>time(ms,zh)
  const row=report.rows.find(x=>x.key===key)
  if (!row) throw new Error('unknownMetric')
  const {en,cn,left,right,change}=row
  const amount=f(Math.abs(change))
  const title=l(en+' · Median '+(change===0?'unchanged':(change<0?'down ':'up ')+amount),
    cn+'的中位数'+(change===0?'不变':(change<0?'减少 ':'增加 ')+amount))
  const clear=right.max<left.min||left.max<right.min
  let why
  if (clear) {
    const [low,high]=change<0?['B','A']:['A','B']
    const edge=change<0?[right.max,left.min]:[left.max,right.min]
    why=l(`Every selected ${low} run was shorter on this measure. Its maximum (${f(edge[0])}) is below the ${high} minimum (${f(edge[1])}).`,
      `所选轮次中，${low} 组每次都更短。${low} 组最长 ${f(edge[0])}，仍短于 ${high} 组最短的 ${f(edge[1])}。`)
  } else if (left.min===left.max&&right.min===right.max) {
    why=l('Every selected run has the same value on this measure.','所选轮次在这项指标上完全相同。')
  } else {
    const faster=right.values.filter(ms=>ms<left.median).length
    why=l(`The ranges overlap. ${faster} of ${report.countB} runs in B are below the A median of ${f(left.median)}.`,
      `两组取值范围有重叠。B 组 ${report.countB} 轮里有 ${faster} 轮低于 A 组的中位数 ${f(left.median)}。`)
  }
  let next
  if (!report.sameTools) next=l('Tool categories or counts differ. Match the work performed before interpreting the change.',
    '各轮工具类型或次数不同。先确认两组完成的工作相当，再解释差异。')
  else if (Math.min(report.countA,report.countB)<3) next=l('Only two runs in at least one group. Repeat both conditions before drawing a conclusion.',
    '至少一组只有两轮。建议在两种条件下各补几轮，再判断是否稳定。')
  else if (clear) next=l('Tool categories and counts match. Repeat in alternating order with the same model and task to check whether the separation holds.',
    '每轮的工具类型和次数相同。保持模型和任务一致，交替复测两种条件，检查差异能否再次出现。')
  else next=l('Keep the task and model fixed and repeat in alternating order. The samples show no consistent separation on this measure.',
    '现有样本在这项指标上没有完全分开。保持任务和模型不变，交替复测两种条件。')
  return {title,why,next,clear}
}

export function trialSummary(report,key,zh=false,demo=false) {
  const l=(en,cn)=>zh?cn:en, f=v=>time(v,zh)
  const finding=trialFinding(report,key,zh)
  const out=['## Waitscope · '+finding.title,'']
  if (demo) out.push(l('Synthetic example','合成示例'),'')
  out.push(l(`Runs in A / B · ${report.countA} / ${report.countB}`,`轮次数 A / B · ${report.countA} / ${report.countB}`),'',
    finding.why,'',finding.next,'',
    l('| Median | A | B | B − A |','| 中位数 | A | B | B − A |'),'| --- | ---: | ---: | ---: |')
  for (const r of report.rows) {
    const change=(r.change<0?'−':r.change>0?'+':'')+f(Math.abs(r.change))
    out.push('| '+[l(r.en,r.cn),f(r.left.median),f(r.right.median),change].join(' | ')+' |')
  }
  out.push('',l('Each column reports independent medians. They need not add up. These samples alone cannot establish causation.',
    '各项单独取中位数，不能直接相加。这些样本无法单独证明因果关系。'))
  return out.join('\n')+'\n'
}
