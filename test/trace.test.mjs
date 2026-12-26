import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createReader, limits, readTrace, parseTrace } from '../src/trace.mjs'
import { measure, shorten } from '../src/measure.mjs'
import { asJson, summary, timelineSvg } from '../src/present.mjs'

const example = name => readFile(new URL('../examples/' + name + '.jsonl',import.meta.url),'utf8')
const stamp = ms => new Date(Date.UTC(2026,0,1)+ms).toISOString()
const event = (ms,type,p={}) => ({timestamp: stamp(ms),type:'event_msg',payload:{type,...p}})
const start = (ms=0) => event(ms,'task_started')
const stop = (ms=10000) => event(ms,'task_complete')
const call = (ms,id='a',name='exec_command') => ({
  type:'response_item',timestamp:stamp(ms),payload:{type:'function_call',call_id:id,name}
})
const result = (ms,id='a',output='') => ({
  type:'response_item',timestamp:stamp(ms),payload:{type:'function_call_output',call_id:id,output}
})
const claude = (ms,type,content,extra={})=>({type,timestamp:stamp(ms),message:{role:type,content},...extra})
const log = (...records) => records.map(x=>JSON.stringify(x)).join('\n')
const turn = async (...records) => (await parseTrace(log(...records))).turns[0]

test('Codex example and public arithmetic', async () => {
  const trace = await parseTrace(await example('codex'))
  assert.equal(trace.source,'codex')
  assert.equal(trace.turns.length,3)
  const [t, next, replay] = trace.turns, s = measure(t)
  assert.equal(t.ms,120000)
  assert.equal(t.firstTokenMs,2100)
  assert.equal(t.calls[1].wallMs,62000)
  assert.equal(s.sumMs,180000)
  assert.equal(s.coveredMs,100000)
  assert.equal(s.parallelMs,51000)
  assert.equal(s.excessMs,80000)
  assert.equal(s.peak,3)
  assert.deepEqual(s.solo,[9000,13000,0,0,11000,16000])
  assert.deepEqual(shorten(t,s,1,50),{newEnd:50000,cutMs:32000,freedMs:3000,maskedMs:29000,afterMs:97000,released:[{start:79000,end:82000}]})
  assert.equal(next.ms,41000)
  assert.equal(next.calls[1].kind,'input')
  assert.equal(replay.ms,46000)
  assert.equal(replay.observedMs,20)
  assert.equal(replay.calls[0].wallMs,24100)
  assert.equal(replay.calls[0].start,null)
  assert.equal(measure(replay),null)
})
test('Claude: reverse-order results, duration event, unfinished call', async ()=>{
  const trace = await parseTrace(await example('claude'))
  const [a,b] = trace.turns
  assert.equal(trace.source,'claude')
  assert.equal(a.ms,66000)
  assert.equal(measure(a).coveredMs,50000)
  assert.equal(measure(a).parallelMs,26000)
  assert.deepEqual(a.calls.map(c=>c.kind),['search','read','write','agent','shell'])
  assert.equal(b.ms,12000)
  assert.equal(b.state,'inferred')
  assert.equal(b.warnings.pending,1)
  assert.equal(b.calls.length,1)
})
test('no gap between user turns leaks into inferred Claude turns', async ()=>{
  const trace = await parseTrace(log(claude(0,'user','a'),claude(10,'assistant','b'),
    claude(30000,'user','c'),claude(32000,'assistant','d'),claude(35000,'assistant','e',{isSidechain:true})))
  assert.deepEqual(trace.turns.map(t=>t.ms),[10,2000])
})
test('meta, compact summaries, progress, sidechains and tool results do not create prompts', async ()=>{
  const trace = await parseTrace(log(
    claude(0,'user',[{type:'text',text:'artificial'}]),
    claude(1,'assistant',[{type:'tool_use',id:'a',name:'Bash'}]),
    claude(2,'user','x',{isMeta:true}),claude(3,'user','y',{isCompactSummary:true}),
    claude(4,'user','z',{isSidechain:true}),claude(5,'progress','w'),
    claude(8,'user',[{type:'tool_result',tool_use_id:'a'},{type:'text',text:'x'}])
  ))
  assert.equal(trace.turns.length,1)
  assert.equal(trace.turns[0].calls[0].end,8)
})
test('partial and interrupted turns never assume a pending call ran until the next prompt',async ()=>{
  const trace = await parseTrace(log(start(),call(15),start(5000),result(6000),event(9000,'turn_aborted'),start(12000),call(12099)))
  assert.deepEqual(trace.turns.map(t=>t.state),['partial','aborted','open'])
  assert.deepEqual(trace.turns.map(t=>t.ms),[15,4000,99])
  assert.deepEqual(trace.turns.map(t=>t.calls.length),[0,0,0])
  assert.equal(trace.turns[1].warnings.orphan,1)
})
test('duplicate IDs, unmatched results and reversed times do not inflate coverage',async ()=>{
  const t = await turn(start(),call(10,'a'),call(20,'a'),result(25,'a'),call(100,'b'),result(80,'b'),result(110,'none'),
    call(150,'c'),result(150,'c'),call(170,''),call(190,'d'),stop())
  assert.equal(t.warnings.duplicate,1)
  assert.equal(t.warnings.orphan,2)
  assert.equal(t.warnings.outOfOrder,1)
  assert.equal(t.warnings.reversed,1)
  assert.equal(t.warnings.instant,1)
  assert.equal(t.warnings.pending,1)
  assert.equal(t.warnings.missingId,1)
  assert.equal(measure(t).coveredMs,0)
})
test('native events are a fallback, not a source of double counting',async ()=>{
  const a=event(10,'exec_command_begin',{call_id:'native'})
  const b=event(30,'exec_command_end',{call_id:'native'})
  const nested=await turn(start(),call(5),a,b,result(40),stop())
  assert.equal(measure(nested).sumMs,35)
  const fallback=await turn(start(),a,b,stop())
  assert.equal(measure(fallback).sumMs,20)
  assert.equal(fallback.warnings.fallback,1)
})
test('no unverified time placement for missing, misaligned or rewritten boundaries',async ()=>{
  const partial=await turn(call(0),result(25),event(50,'task_complete',{duration_ms:53000}))
  assert.equal(partial.timing,'unplaced')
  assert.equal(partial.warnings.missingStart,1)
  assert.equal(partial.ms,53000)
  const drift=await turn(event(0,'task_started',{started_at:1}),call(5),result(10),stop())
  assert.equal(drift.warnings.clock,1)
  const id=await turn(event(0,'task_started',{turn_id:'one'}),event(30,'task_complete',{turn_id:'two'}))
  assert.equal(measure(id),null)
  assert.equal(id.warnings.turnId,1)
  const endOnly=await turn(event(50,'task_complete',{duration_ms:5000}))
  assert.equal(endOnly.ms,5000)
  assert.equal(measure(endOnly),null)
})
test('bounded response headers do not change event placement',async ()=>{
  const t=await turn(start(),call(1),result(11,'a','Wall time: 2.5000 seconds\nOutput:\nprivate'),
    call(21,'b'),result(22,'b','ordinary content\nWall time: 8 seconds\nOutput:'),
    call(40,'c'),result(50,'c',[{type:'input_text',text:'Script completed\nWall time 0.323 seconds (code-mode 0.320 seconds; overhead 0.003 seconds)\nOutput:\n'}]),stop())
  assert.deepEqual(t.calls.map(c=>c.wallMs),[2500,null,323])
  assert.equal(t.warnings.timerLonger,2)
  assert.equal(measure(t).coveredMs,21)
})
test('skip malformed lines, require zones, parse timestamps with offsets, no invalid dates',async ()=>{
  const s = log(start(),{...call(0),timestamp:'2026-01-01T08:00:01+08:00'},
    {...result(1),timestamp:'2026-01-01T00:00:01.250000Z'},
    {...call(50),timestamp:'2026-02-30T00:00:00Z'},{...call(30),timestamp:'2026-01-01T01:00:00'},stop())
  const r = await parseTrace('wrong\n\nnull\n'+s)
  assert.deepEqual(r.warnings,{invalidJson:2,timestamp:2})
  assert.equal(measure(r.turns[0]).coveredMs,250)
})
test('UTF-8 streaming works across arbitrary chunk boundaries, BOM, CRLF and no final newline',async ()=>{
  const s='\ufeff'+log(start(),call(1,'文件'),result(12,'文件'),stop()).replaceAll('\n','\r\n')
  const buf = Buffer.from(s)
  const r=await readTrace(Array.from(buf,n=>Buffer.of(n)))
  assert.equal(r.turns[0].calls[0].end,12)
  assert.deepEqual(r.warnings,{})
})
test('a large skipped line cannot eat the next record',async ()=>{
  const over = Buffer.alloc(limits.lineChars+1,65)
  const r=await readTrace([over,Buffer.from('\n'+log(start(),stop()))])
  assert.equal(r.warnings.longLine,1)
  assert.equal(r.turns.length,1)
})
test('fixed error codes for unsupported, mixed and excessive input',async ()=>{
  await assert.rejects(parseTrace('not a log'),/unsupported/)
  await assert.rejects(parseTrace(log(start(),claude(10,'user','synthetic'))),/mixed/)
  await assert.rejects(readTrace([{byteLength:limits.bytes+1}]),/tooLarge/)
  const r = createReader()
  const s = JSON.stringify(start())
  for (let i=0;i<limits.turns;i++) r.line(s)
  assert.throws(()=>r.line(s),/tooManyTurns/)
})
test('synthetic canary content, IDs, timestamps, unknown tools and arbitrary keys stay out of exports',async ()=>{
  const canary='DO_NOT_PUBLISH</script><script>redacted</script>'
  const records=[start(),call(100,canary,canary),result(180,canary,canary),call(190,'a','mcp__'+canary),
    result(250,'a','Wall time: 0.01 seconds\nOutput:\n'+canary),stop()]
  records[1].payload.arguments=canary
  const r=await parseTrace(log(...records))
  assert.deepEqual(r.turns[0].calls.map(c=>c.kind),['other','mcp'])
  for (const s of [JSON.stringify(r),asJson(r),timelineSvg(r,0),summary(r,0)]) {
    assert.doesNotMatch(s,/DO_NOT_PUBLISH|script>|2026-01-01|redacted|mcp__/)
  }
})

test('older Codex message-only prompts split before idle time, even with both prompt records',async()=>{
  const msg=(ms,role)=>({type:'response_item',timestamp:stamp(ms),payload:{type:'message',role}})
  const trace=await parseTrace(log(msg(0,'user'),event(0,'user_message'),call(5),result(10),msg(12,'assistant'),
    msg(2500,'user'),event(2500,'user_message'),msg(3200,'assistant')))
  assert.deepEqual(trace.turns.map(t=>t.ms),[12,700])
})
test('short replays and out-of-turn results have explicit quality markers',async()=>{
  const t=await turn(start(),call(1),result(2),event(3,'task_complete',{duration_ms:900}))
  assert.equal(t.timing,'unplaced')
  const spilled=await turn(start(),call(10),result(150),stop(100))
  assert.equal(spilled.warnings.outside,1)
  assert.equal(spilled.calls.length,0)
})
test('sorting and shortening presentation never edit the projection',async()=>{
  const trace=await parseTrace(await example('codex'))
  const before=JSON.stringify(trace)
  const summaryText=summary(trace,0,false,5,50)
  assert.match(summaryText,/Selected call.*#6 Shell/)
  assert.match(summaryText,/Coverage reduction.*8s/)
  assert.match(timelineSvg(trace,0,false,5,50),/8s less coverage/)
  assert.equal(before,JSON.stringify(trace))
})
