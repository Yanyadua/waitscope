import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseTrace} from '../src/trace.mjs'
import {diagnoseTurn,phaseTotals,rankHalves} from '../src/diagnose.mjs'
import {describeFinding} from '../src/insight.mjs'
import {measure,shorten} from '../src/measure.mjs'
import { time, kindName } from '../src/present.mjs'
import { summary, asJson } from '../src/report.mjs'
import {compareTurns,phaseChanges,explainChanges,comparisonSummary} from '../src/compare.mjs'

const span=(start,end,kind='code')=>({kind,start,end,wallMs:null})
const turn=(calls,opts={})=>({ms:100000,timing:'events',state:'complete',firstTokenMs:null,observedMs:100000,
  reportedMs:null,warnings:{},calls,...opts})
const trace=(...turns)=>({source:'codex',version:1,warnings:{},turns})
const explain=(t,zh=true,w={})=>describeFinding(diagnoseTurn(t,measure(t),w),zh,v=>time(v,zh),k=>kindName(k,zh))
const sample=await parseTrace(readFileSync(new URL('../examples/codex.jsonl',import.meta.url),'utf8'))
const pair=await parseTrace(readFileSync(new URL('../examples/compare.jsonl',import.meta.url),'utf8'))
const step=(ms,type,payload)=>JSON.stringify({timestamp:new Date(Date.UTC(2024,3,2)+ms).toISOString(),type,payload})

test('the highest-value half-trim in the public fixture is shorter than the longest call',()=>{
  const t=sample.turns[0],d=diagnoseTurn(t,measure(t))
  assert.equal(d.type,'tool')
  assert.equal(d.best.index,5)
  assert.equal(d.longest.index,1)
  assert.equal(d.best.freedMs,8000)
  assert.equal(d.longest.freedMs,3000)
  assert.match(explain(t).why,/#6.*8秒.*#2.*29秒.*3秒/)
  assert.match(explain(sample.turns[1]).next,/询问/)
  assert.equal(JSON.parse(asJson(sample,0)).turns[0].analysis.callNumber,6)
})
test('the next test changes with the scope of a reported timer and for input waits',()=>{
  const call=span(1000,91000,'shell')
  const run=wallMs=>explain(turn([{...call,wallMs}])).next
  assert.match(run(null),/单独计时/)
  assert.match(run(12000),/自报只有 12秒.*审批或排队/)
  assert.match(run(87000),/自报 87秒.*工作量/)
  assert.match(run(93000),/超出调用跨度/)
  assert.match(explain(turn([{...call,kind:'input'}])).next,/保留必要的安全审批/)
  assert.deepEqual(rankHalves(turn([]),null),{best:null,longest:null,ties:0})
})
test('one independent late-gap fixture makes an observable prediction and retains no message body',async()=>{
  const raw=readFileSync(new URL('../examples/after.jsonl',import.meta.url),'utf8')
  const example=await parseTrace(raw)
  const t=example.turns[0]
  const {analysis}=JSON.parse(asJson(example,0)).turns[0]
  assert.deepEqual(analysis,{focus:'after',beforeMs:4000,betweenMs:6000,afterMs:40000,lastResultToFinalMs:38000})
  assert.match(summary(example,0),/median time after the last tool/)
  assert.match(explain(t).why,/66.7%.*38秒.*2秒.*#2.*3秒/)
  const alt=raw.replace('"response_item","payload":{"type":"message","role":"assistant"','"event_msg","payload":{"type":"agent_message","message":"NOT_REPORT_DATA"')
  assert.deepEqual(await parseTrace(alt),example)
  assert.doesNotMatch(asJson(await parseTrace(alt),0),/NOT_REPORT_DATA/)
})
test('early, middle and late gaps prompt different tests and reconcile with coverage',()=>{
  const a=turn([span(60000,85000)],{firstTokenMs:25000})
  const b=turn([span(1000,9000),span(38000,45000),span(85000,90000)])
  const c=turn([span(5000,23000)],{finalAnswerMs:96000})
  for(const [t,expected] of [[a,'before'],[b,'between'],[c,'after']]) {
    const s=measure(t),d=diagnoseTurn(t,s)
    assert.equal(d.type,expected)
    const p=d.parts
    assert.equal(p.beforeMs+p.coveredMs+p.betweenMs+p.afterMs,t.ms)
    assert.match(summary(trace(t),0,true),/调用之间/)
    for(const lang of [true,false]) assert.doesNotMatch(JSON.stringify(explain(t,lang)),/undefined|NaN|Infinity/)
  }
  assert.match(explain(a).why,/25秒/)
  assert.match(explain(b).why,/2 段.*69秒.*45秒.*85秒/)
  assert.deepEqual(diagnoseTurn(b,measure(b)).focus,{start:45000,end:85000})
  assert.match(explain(c).why,/73秒.*4秒/)
  assert.match(explain(c).next,/三行/)
  assert.match(explain({...c,finalAnswerMs:24000}).next,/收尾/)
  assert.doesNotMatch(explain({...c,finalAnswerMs:undefined}).why,/最终回复/)
  assert.equal(diagnoseTurn(turn([span(45000,55000)]),measure(turn([span(45000,55000)]))).type,'gaps')
})
test('only explicit final-reply markers on complete turns can place a reply after the last tool',async()=>{
  const raw=(role,phase,at=8300,closed=true)=>[
    step(0,'event_msg',{type:'task_started'}),
    step(1000,'response_item',{type:'function_call',call_id:'secret',name:'read_file'}),
    ...(at<2000?[step(at,'response_item',{type:'message',role,phase})]:[]),
    step(2000,'response_item',{type:'function_call_output',call_id:'secret'}),
    ...(at>=2000?[step(at,'response_item',{type:'message',role,phase,content:'PRIVATE_CANARY'})]:[]),
    ...(closed?[step(10000,'event_msg',{type:'task_complete'})]:[])
  ].join('\n')
  const e=await parseTrace(raw('assistant','final_answer'))
  assert.equal(e.turns[0].finalAnswerMs,8300)
  assert.equal(JSON.parse(asJson(e,0)).turns[0].analysis.lastResultToFinalMs,6300)
  assert.doesNotMatch(asJson(e,0)+summary(e,0),/PRIVATE_CANARY|secret|2024-04-02/)
  for(const v of [raw('user','final_answer'),raw('assistant','commentary'),raw('assistant',undefined),
    raw('assistant','final_answer',1500),raw('assistant','final_answer',8300,false)]) {
    assert.equal((await parseTrace(v)).turns[0].finalAnswerMs,undefined)
  }
})
test('invalid boundaries, incomplete timing and absent calls never produce a ranked optimization',()=>{
  const base=turn([span(5000,10000)])
  for(const [t,w,expected] of [
    [{...base,timing:'unplaced'},{},'clock'],[{...base,state:'aborted'},{},'partial'],
    [{...base,warnings:{pending:1}},{},'quality'],[base,{longLine:1},'quality'],
    [turn([]),{},'empty'],[turn([],{ms:0}),{},'instant']]){
    const d=diagnoseTurn(t,measure(t),w)
    assert.equal(d.type,expected)
    assert.equal(d.best,undefined)
    assert.doesNotMatch(explain(t,true,w).title,/优先试着|先查最后/)
  }
})
test('identical parallel intervals produce no single-call suggestion',()=>{
  const t=turn([span(0,100000),span(0,100000)])
  const d=diagnoseTurn(t,measure(t))
  assert.equal(d.type,'overlap')
  assert.equal(d.best.freedMs,0)
  assert.match(explain(t).why,/仍有其他调用覆盖/)
})
test('1,000 varied timelines match a per-call trim simulation and disjoint phase sums',()=>{
  let seed=381
  const next=n=>{seed=(seed*48271)%2147483647;return seed%n}
  for(let n=0;n<1000;n++){
    const ms=next(85)+1
    const t=turn(Array.from({length:next(25)+1},()=>span(...[next(ms+1),next(ms+1)].sort((a,b)=>a-b))),{ms})
    const s=measure(t),p=phaseTotals(s)
    if(!s.coveredMs){assert.equal(p,null);continue}
    const ranks=rankHalves(t,s)
    const cuts=t.calls.map((_,i)=>shorten(t,s,i,50).freedMs)
    assert.equal(ranks.best.freedMs,Math.max(...cuts))
    assert.equal(ranks.best.freedMs,cuts[ranks.best.index])
    assert.equal(ranks.ties,cuts.filter((x,i)=>x===ranks.best.freedMs&&t.calls[i].end>t.calls[i].start).length)
    const positive=t.calls.filter(c=>c.end>c.start)
    assert.equal(p.beforeMs,Math.min(...positive.map(c=>c.start)))
    assert.equal(p.afterMs,ms-Math.max(...positive.map(c=>c.end)))
    assert.equal(p.beforeMs+p.coveredMs+p.betweenMs+p.afterMs,ms)
  }
})
test('comparison explains compensating movements even if elapsed time stays constant',()=>{
  const a=trace(turn([span(0,25000)],{finalAnswerMs:90000}))
  const b=trace(turn([span(0,75000)],{finalAnswerMs:95000}))
  const report=compareTurns(a,0,b,0)
  assert.equal(report.delta.elapsedMs,0)
  assert.equal(phaseChanges(report).reduce((n,d)=>n+d.change,0),0)
  assert.match(explainChanges(report,true).why,/增加 50秒.*减少 50秒/)
  const shorter=trace(turn([span(0,25000)],{ms:65000,finalAnswerMs:59000}))
  const d=compareTurns(a,0,shorter,0)
  assert.equal(explainChanges(d,true).focus,'afterMs')
  assert.match(comparisonSummary(d,true),/65秒.*34秒/)
  const late=trace(turn([span(0,25000)],{ms:70000,finalAnswerMs:65000}))
  const later=trace(turn([span(0,25000)],{ms:100000,finalAnswerMs:65500}))
  assert.match(explainChanges(compareTurns(late,0,later,0),true).next,/结束流程/)
  for(const bad of [compareTurns(a,0,a,0),compareTurns(a,0,trace(turn([])),0),
    compareTurns(a,0,{...b,source:'claude'},0),compareTurns(sample,2,pair,0)]){
    assert.equal(phaseChanges(bad).length,0)
    assert.equal(explainChanges(bad,true),null)
  }
})
test('two-turn example identifies the largest movement without confusing call sum and coverage',()=>{
  for(const r of [compareTurns(sample,0,pair,0),compareTurns(pair,0,sample,0)]){
    assert.equal(explainChanges(r,false).focus,'coveredMs')
    assert.equal(phaseChanges(r).reduce((n,a)=>n+a.change,0),r.delta.elapsedMs)
    assert.match(explainChanges(r,true).why,/12秒/)
  }
})
