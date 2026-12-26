import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseTrace } from '../src/trace.mjs'
import { compareTurns, comparisonTitle, comparisonNotes, comparisonSummary, shownValue } from '../src/compare.mjs'

const sample = name => readFileSync(new URL('../examples/'+name+'.jsonl',import.meta.url),'utf8')
const a = await parseTrace(sample('codex'))
const b = await parseTrace(sample('compare'))
const claude = await parseTrace(sample('claude'))

test('more summed tool time can coincide with a shorter turn',()=>{
  const report=compareTurns(a,0,b,0)
  assert.equal(report.status,'complete')
  assert.deepEqual(report.delta,{
    elapsedMs:-18000,coveredMs:-12000,uncoveredMs:-6000,sumMs:8000,excessMs:20000,
    parallelMs:3000,longestGapMs:0,firstTokenMs:-100,pairs:0,peak:1
  })
  assert.equal(report.categories[0].kind,'shell')
  assert.deepEqual(report.categories[0].first,{count:2,sumMs:80000})
  assert.deepEqual(report.categories[0].second,{count:2,sumMs:88000})
  assert.match(comparisonTitle(report,true),/减少 18秒/)
  assert.match(comparisonSummary(report,true,true),/合成示例/)
  assert.match(comparisonTitle(compareTurns(b,0,a,0),false),/rose by 18s/)
})

test('Markdown includes paired counts and keeps absent categories at zero in both languages',()=>{
  const report=compareTurns(a,0,b,0)
  assert.match(comparisonSummary(report),/\| Shell \| 2 → 2 \| 80s \| 88s \| \+8s \|/)
  assert.match(comparisonSummary(report,true),/\| 终端 \| 2 → 2 \| 80秒 \| 88秒 \| \+8秒 \|/)
  const edited=structuredClone(b)
  edited.turns[0].calls=edited.turns[0].calls.filter(c=>c.kind!=='shell')
  const shorter=comparisonSummary(compareTurns(a,0,edited,0))
  assert.match(shorter,/\| Shell \| 2 → 0 \| 80s \| 0s \| −80s \|/)
  assert.match(comparisonSummary(compareTurns(edited,0,a,0)),/\| Shell \| 0 → 2 \| 0s \| 80s \| \+80s \|/)
  assert.doesNotMatch(comparisonSummary(compareTurns(a,2,b,0)),/Calls \(A → B\)/)
})

test('a bad clock on either side withholds every delta, including call counts',()=>{
  for (const report of [compareTurns(a,2,b,0),compareTurns(b,0,a,2)]) {
    assert.equal(report.status,'unplaced')
    assert.deepEqual(report.categories,[])
    assert.ok(Object.values(report.delta).every(x=>x===null))
    assert.match(comparisonTitle(report,false),/Conflicting/)
    assert.match(comparisonSummary(report,true),/未计算差值/)
  }
  for (const index of [-1,3,NaN,0.5,'1']) assert.throws(()=>compareTurns(a,index,b,0),/invalidTurn/)
})

test('incomplete turns, same selection, cross-client data and missing TTFT are explicit',()=>{
  const x=compareTurns(a,0,claude,1)
  assert.equal(x.status,'observed')
  assert.equal(x.delta.firstTokenMs,null)
  assert.match(comparisonNotes(x,false).join(' '),/clients.*boundaries.*no normal finish/)
  assert.match(comparisonTitle(x,false),/Observed duration/)
  assert.equal(shownValue('firstTokenMs',null,false,true),'—')
  assert.equal(shownValue('elapsedMs',0,true,true),'0秒')
  const identical=compareTurns(a,1,a,1)
  assert.equal(identical.same,true)
  assert.equal(identical.delta.elapsedMs,0)
  assert.match(comparisonSummary(identical,false),/same turn/)
  assert.equal(compareTurns(a,1,a,0).same,false)
})

test('no commands, paths, prompts, IDs, custom tool names or calendar dates appear in a report',async()=>{
  const secret='PRIVATE-EXAMPLE-NEVER-RENDER'
  const trace=await parseTrace(sample('claude').replaceAll('Example',secret).replaceAll('Synthetic',secret)
    .replaceAll('Grep','mcp__'+secret).replaceAll('"a"','"'+secret+'"'))
  const r=compareTurns(trace,0,trace,1)
  const out=JSON.stringify(r)+comparisonSummary(r,false)+comparisonSummary(r,true)
  assert.doesNotMatch(out,/PRIVATE-EXAMPLE|2026-02-02|mcp__|Synthetic example|tool_use_id/)
  assert.match(out,/MCP/)
})

test('a zero-length trace and a trace with no calls have meaningful zero and gap values',()=>{
  const empty=ms=>({source:'codex',warnings:{},turns:[{ms,state:'complete',warnings:{},calls:[],timing:'events',firstTokenMs:null}]})
  const x=compareTurns(empty(0),0,empty(5),0)
  assert.equal(x.delta.uncoveredMs,5)
  assert.equal(x.delta.coveredMs,0)
  assert.equal(x.delta.longestGapMs,5)
  assert.equal(x.delta.peak,0)
  assert.equal(x.delta.firstTokenMs,null)
  assert.doesNotMatch(comparisonSummary(x,false),/NaN|Infinity|undefined/)
})

test('500 synthetic pairs reconcile independent duration counts and reverse exactly',()=>{
  let rand=42
  const next=n=>{ rand=(rand*16807)%2147483647;return rand%n }
  function side() {
    const ms=next(60)
    const calls=Array.from({length:next(18)},()=>{
      const [start,end]=[next(ms+1),next(ms+1)].sort((x,y)=>x-y)
      return {start,end,kind:next(2)?'shell':'web'}
    })
    const counts=Array.from({length:ms},(_,x)=>calls.filter(c=>c.start<=x&&x<c.end).length)
    const turn={ms,calls,timing:'events',state:'complete',warnings:{},firstTokenMs:null}
    return {trace:{source:'codex',turns:[turn],warnings:{}},excess:counts.reduce((v,n)=>v+Math.max(0,n-1),0)}
  }
  for(let i=0;i<500;i++) {
    const left=side(), right=side()
    const forward=compareTurns(left.trace,0,right.trace,0)
    const reverse=compareTurns(right.trace,0,left.trace,0)
    const d=forward.delta
    assert.equal(d.excessMs,right.excess-left.excess)
    assert.equal(d.elapsedMs,d.coveredMs+d.uncoveredMs)
    assert.equal(d.elapsedMs,d.sumMs-d.excessMs+d.uncoveredMs)
    assert.equal(d.sumMs,forward.categories.reduce((n,g)=>n+g.change,0))
    for (const [k,v] of Object.entries(d)) {
      if(v===null)assert.equal(reverse.delta[k],null)
      else assert.equal(v+reverse.delta[k],0)
    }
  }
})
