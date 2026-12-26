import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseTrace } from '../src/trace.mjs'
import { turnNumbers, compareTrials, trialFinding, trialSummary } from '../src/repeat.mjs'
const raw=readFileSync(new URL('../examples/repeat.jsonl',import.meta.url),'utf8')
const t=await parseTrace(raw)
const a='1,3,5',b='2,4,6'
const report=compareTrials(t,a,t,b)

test('repeated runs compare observed ranges, medians and similar tool profiles',()=>{
  const snapshot=JSON.stringify(t)
  assert.equal(report.sameTools,true)
  assert.equal(report.countA,3)
  assert.equal(report.countB,3)
  const r=report.rows.find(v=>v.key==='afterMs')
  assert.deepEqual(r.left,{median:40000,min:38000,max:42000,values:[38000,40000,42000]})
  assert.deepEqual(r.right,{median:16000,min:14000,max:18000,values:[14000,16000,18000]})
  assert.equal(r.change,-24000)
  assert.match(trialFinding(report,'afterMs',true).why,/18秒.*38秒/)
  assert.equal(trialFinding(report,'coveredMs').clear,false)
  assert.match(trialFinding(report,'coveredMs').why,/1 of 3 runs/)
  assert.match(trialFinding(report,'betweenMs').why,/Every selected run has the same/)
  assert.match(trialFinding(compareTrials(t,b,t,a),'afterMs').title,/up 24s/)
  assert.match(trialFinding(report,'afterMs').next,/alternating order/)
  assert.throws(()=>trialFinding(report,'arbitrary'),/unknownMetric/)
  assert.equal(JSON.stringify(t),snapshot)
})

test('each selected turn is counted once and invalid or incomplete runs are never silently dropped',()=>{
  assert.deepEqual(turnNumbers('1-3，5、6  8',8),[1,2,3,5,6,8])
  for (const bad of ['1','2-1','-4','x,y','1-12001','1,2,2','1-2,2','0,1','1.5,2','1,2,<script>','1'.repeat(4097)]) {
    assert.throws(()=>turnNumbers(bad,6),/few|numbers|duplicate/)
  }
  assert.throws(()=>compareTrials(t,a,t,'1-2'),/duplicate/)
  assert.throws(()=>compareTrials(t,a,{...t,source:'claude'},b),/source/)
  assert.throws(()=>compareTrials(t,a,{...t,warnings:{longLine:1}},b),/quality/)
  for (const changes of [{state:'partial'},{timing:'unplaced'},{calls:[]},{warnings:{pending:1}}]) {
    const problem=structuredClone(t)
    Object.assign(problem.turns[3],changes)
    assert.throws(()=>compareTrials(t,a,problem,b),/quality/)
  }
})

test('even group sizes, different tools and small samples get appropriate caveats',()=>{
  const second=structuredClone(t)
  second.turns[0].ms+=1
  const run=compareTrials(t,'1,3',second,'1,2')
  assert.equal(run.rows[0].right.median,48500.5)
  assert.match(trialFinding(run,'afterMs').next,/Only two runs/)
  second.turns[0].calls[0].kind='other'
  const different=compareTrials(t,a,second,a)
  assert.equal(different.sameTools,false)
  assert.match(trialFinding(different,'afterMs').next,/Tool categories or counts differ/)
  assert.match(trialSummary(different,'afterMs',true),/各项单独取中位数/)
})

test('aggregate export omits the raw input, turn numbers and individual samples',async()=>{
  const sensitive=await parseTrace(raw.replaceAll('trial-','sensitive-canary-').replaceAll('"output":""','"output":"sensitive-canary"'))
  const stats=compareTrials(sensitive,a,sensitive,b)
  const output=trialSummary(stats,'afterMs',false,true)
  assert.match(output,/Synthetic example/)
  assert.match(output,/40s \| 16s \| −24s/)
  assert.doesNotMatch(output,/sensitive-canary|1,3,5|2,4,6|2026-01|first-1|9000|38,40,42/i)
})
