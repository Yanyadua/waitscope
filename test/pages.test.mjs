import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Script, createContext } from 'node:vm'
import { parseTrace } from '../src/trace.mjs'
import { runWorker } from '../test-support/browser.mjs'

const file = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')
const pages = ['try','try/zh','compare']
function bundle(page) {
  const html = file('docs/'+page+'/index.html')
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1]
  const digest = createHash('sha256').update(code).digest('base64')
  assert.ok(html.includes("script-src 'sha256-"+digest+"'"))
  return {html,code}
}
function start(page,search='') {
  const {code}=bundle(page)
  const elements=new Map()
  const $=id=>{
    if (!elements.has(id)) elements.set(id,{
      innerHTML:'',value:'',dataset:{},focus(){},select(){},scrollIntoView(){},
      addEventListener(name,fn){this['on'+name]=fn},
      querySelector(){return null},showModal(){this.open=true},
      close(){this.open=false;this.onclose?.()},replaceChildren(){this.innerHTML=''}
    })
    return elements.get(id)
  }
  const answers=[$('answer0'),$('answer1')]
  answers.forEach((e,i)=>e.dataset.answer=String(i))
  const document={
    documentElement:{},getElementById:$,querySelector:$,querySelectorAll:()=>answers,addEventListener(){}
  }
  const workers=[]
  class Worker {
    constructor(){workers.push(this)}
    terminate(){this.stopped=true}
    postMessage(data,transfer){
      this.messages ??= []
      this.messages.push(structuredClone(data,{transfer:transfer??[]}))
      this.detached=transfer?.[0].byteLength===0
    }
    send(data){return this.onmessage({data})}
  }
  let copied
  const context=createContext({document,location:{search,protocol:'https:'},navigator:{
    language:'en-US',clipboard:{writeText(text){copied=text}}
  },setTimeout(){},clearTimeout(){},URLSearchParams,Worker,Blob,URL})
  const run=script=>new Script(script).runInContext(context)
  run(code)
  const action=(cmd,side)=>$('view').onclick({target:{closest:()=>({dataset:{cmd,side}})}})
  return {$,run,action,workers,context,clipboard:()=>copied}
}

test('standalone pages use hash-pinned scripts and no telemetry or runtime dependencies',()=>{
  for(const page of pages) {
    const {html,code}=bundle(page)
    assert.match(html,/connect-src 'none'/)
    assert.match(html,/default-src 'none'/)
    assert.match(html,/name="referrer" content="no-referrer"/)
    assert.doesNotMatch(html,/fetch\s*\(|localStorage|sessionStorage|WebSocket|XMLHttpRequest|sendBeacon|indexedDB|@import|<iframe|<script[^>]+src=/i)
    assert.doesNotMatch(code,/__MARK__|__DIGEST__|import \{/)
    assert.ok(html.includes('https://yanyadua.github.io/waitscope/'+page+'/card.png'))
    assert.doesNotMatch(html,/2026-01-0[12]T|rollout-[a-z0-9]+|\/Users\/|\/private\/|localhost|127\.0\.0\.1/)
  }
})
test('both localizations derive the two independent puzzle outcomes from the same turn',async()=>{
  for(const locale of ['try','try/zh']) {
    const {$,run,clipboard}=start(locale)
    assert.equal($('answer').innerHTML,'')
    assert.equal(run('stats.coveredMs'),100000)
    for(const [id,expected] of [[0,3000],[1,8000],[0,3000]]) {
      $('answer'+id).onclick()
      assert.equal(run('scenarios[chosen].freedMs'),expected)
      assert.match($('answer').innerHTML,/97.*92/s)
      assert.match($('answer').innerHTML,/29/)
      assert.ok($('view').innerHTML.includes(id?'92':'97'))
    }
    await $('share').onclick()
    assert.equal(clipboard(),'https://yanyadua.github.io/waitscope/'+locale+'/')
    $('lang').onclick()
    assert.equal(run('chosen'),0)
    $('reset').onclick()
    assert.equal(run('chosen'),-1)
  }
})
test('swapping reverses the comparison, changing language and copying preserve A and B',async()=>{
  const {$,run,action,clipboard}=start('compare','?lang=zh')
  assert.match($('view').innerHTML,/整轮用时减少 18秒/)
  assert.match($('view').innerHTML,/工具覆盖减少 12秒，调用之间减少 8秒，但末次返回后增加 2秒/)
  assert.match($('view').innerHTML,/按四个阶段核对差值/)
  action('swap')
  assert.match($('view').innerHTML,/增加 18秒/)
  $('lang').onclick()
  assert.match($('view').innerHTML,/rose by 18s/)
  action('copy')
  assert.match(clipboard(),/Synthetic example/)
  assert.match(clipboard(),/Tool coverage rose by 12s/)
  assert.match(clipboard(),/\+18s/)
  action('swap')
  assert.equal(run('reportForSlots().delta.elapsedMs'),-18000)
})
test('a single personal file never silently compares with a demo',async()=>{
  const {run,action,context,$}=start('compare')
  context.one=await parseTrace(file('examples/compare.jsonl'))
  context.multi=await parseTrace(file('examples/codex.jsonl'))
  run('replaceFiles([one],null)')
  assert.match($('view').innerHTML,/Choose a second log/)
  assert.equal(run('slots[1]'),null)
  run('replaceFiles([multi],1)')
  assert.equal(run('slots[0].trace===one&&slots[1].trace===multi'),true)
  run('replaceFiles([multi],null)')
  assert.equal(run('slots[0].trace===slots[1].trace && slots[1].index===1'),true)
  action('pick','1')
  $('list').onclick({target:{closest:()=>({dataset:{turn:'2'}})}})
  assert.match($('view').innerHTML,/Conflicting timestamps/)
  assert.doesNotMatch($('view').innerHTML,/class="canvas"/)
  action('clear')
  assert.equal(run('slots.every((s,i)=>s.trace===PRESETS[i])'),true)
  assert.match($('view').innerHTML,/Synthetic example/)
})
test('replacing a sole log with a multi-turn log fills both slots and leaves a second file intact',async()=>{
  const {run,context}=start('compare')
  context.one=await parseTrace(file('examples/compare.jsonl'))
  context.multi=await parseTrace(file('examples/codex.jsonl'))
  run('replaceFiles([one],null);replaceFiles([multi],0)')
  assert.equal(run('slots[0].trace===multi&&slots[1].trace===multi&&slots[1].index===1'),true)
  run('replaceFiles([one],1);replaceFiles([multi],0)')
  assert.equal(run('slots[0].trace===multi&&slots[1].trace===one&&slots[1].index===0'),true)
})

test('local log hints stay in help and out of shared reports',()=>{
  for(const locale of ['zh','en']){
    const {$,action,clipboard}=start('compare','?lang='+locale)
    $('help').onclick()
    for(const dir of ['~/.codex/sessions/','~/.claude/projects/']) assert.ok($('modal').innerHTML.includes(dir))
    $('modal').close()
    action('copy')
    assert.match(clipboard(),/2 → 2/)
    assert.doesNotMatch(clipboard(),/~\/|\.claude\/|\.codex\//)
  }
})

test('two-file loading is atomic, cancellable and ignores late worker messages',async()=>{
  const {run,workers,$,context}=start('compare')
  const trace=await parseTrace(file('examples/claude.jsonl'))
  context.files=[new Blob(['A']),new Blob(['B'])]
  run('openFiles(files)')
  workers[0].send({progress:80})
  assert.equal($('load').value,40)
  workers[0].send({trace})
  assert.ok(workers[0].stopped)
  workers[1].send({error:'unsupported'})
  assert.equal(run('demo'),true)
  assert.match($('modal').innerHTML,/No supported turns/)
  $('modal').close()
  run('openFiles(files)')
  $('modal').close()
  assert.ok(workers[2].stopped)
  workers[2].send({trace})
  assert.equal(run('demo'),true)
  run('openFiles(files)')
  workers[3].send({trace})
  workers[4].send({trace})
  assert.equal(run('demo'),false)
  assert.equal(run('slots[1].trace.source'),'claude')
  assert.ok(!$('modal').open)
  run('openFiles([{size:MAX_BYTES+1}])')
  assert.match($('modal').innerHTML,/256 MiB/)
  assert.equal(run('slots[1].trace.source'),'claude')
  assert.equal(workers.length,5)
})
test('actual comparison worker handles both formats and rejects broken input without echoing data',async()=>{
  const {code}=bundle('compare')
  const worker=JSON.parse(code.match(/^const WORKER = (.+)$/m)[1])
  for(const src of ['codex','claude','compare',null]) {
    const raw=src?file('examples/'+src+'.jsonl'):'DO_NOT_SHOW'
    const {result:data}=await runWorker(worker,raw)
    if(src) assert.deepEqual(data.trace,await parseTrace(raw))
    else assert.deepEqual(data,{error:'unsupported'})
  }
})

test('a worker receives only the file size and one transferable chunk per request',async()=>{
  const {context,run,workers}=start('compare')
  const chunkSize=512*1024
  context.log=Object.assign(new Blob([new Uint8Array(chunkSize),'tail']),{name:'private-name.jsonl'})
  run('openFiles([log])')
  const worker=workers[0]
  assert.deepEqual(worker.messages,[{size:chunkSize+4}])
  await worker.send({read:0})
  assert.equal(worker.messages.length,2)
  assert.equal(worker.messages[1].byteLength,chunkSize)
  assert.equal(worker.detached,true)
  await worker.send({read:chunkSize})
  assert.equal(new TextDecoder().decode(worker.messages[2]),'tail')
  assert.equal(worker.detached,true)
})
test('closing a loading dialog discards the in-flight chunk even if its read succeeds',async()=>{
  const {context,run,workers,$}=start('compare')
  let release
  context.log={size:1,slice(){return {arrayBuffer:()=>new Promise(r=>{release=r})}}}
  run('openFiles([log])')
  const loading=workers[0].send({read:0})
  $('modal').close()
  release(new ArrayBuffer(1))
  await loading
  assert.equal(workers[0].stopped,true)
  assert.deepEqual(workers[0].messages,[{size:1}])
  assert.equal(run('demo'),true)
})
test('file read errors and short reads do not leak paths or replace previous results',async()=>{
  for(const failure of ['reject','short','worker']){
    const {context,run,workers,$}=start('compare')
    context.log={size:12,slice(){return {arrayBuffer:async()=>{
      if (failure==='reject') throw new Error('PRIVATE-FILE-PATH')
      return new ArrayBuffer(11)
    }}}}
    run('openFiles([log])')
    const w=workers[0]
    if(failure==='worker') w.onerror()
    else await w.send({read:0})
    assert.equal(w.stopped,true)
    assert.equal(w.messages.length,1)
    assert.equal(run('demo'),true)
    assert.match($('modal').innerHTML,/Cannot read/)
    assert.doesNotMatch($('modal').innerHTML,/PRIVATE/)
  }
})
test('streaming the bundled parser across a split UTF-8 character agrees with Node',async()=>{
  const worker=JSON.parse(bundle('compare').code.match(/^const WORKER = (.+)$/m)[1])
  const size=512*1024
  const prefix='{"note":"'
  const text=prefix+'x'.repeat(size-prefix.length-1)+'中🌊"}\r\n'+file('examples/codex.jsonl')
  const {events,requests,result}=await runWorker(worker,text)
  assert.deepEqual(requests,[0,size])
  assert.equal(events.at(-2).progress,100)
  assert.deepEqual(result.trace,await parseTrace(text))
  assert.deepEqual((await runWorker(worker,'')).result,{error:'unsupported'})
  assert.deepEqual((await runWorker(worker,'invalid',0)).result,{error:'unreadable'})
})

test('multi-run demo supports language, selection, attribution warnings and export',()=>{
  const {$,action,clipboard,run}=start('compare','?repeat=1&lang=zh')
  assert.match($('trials').innerHTML,/中位数减少 24秒/)
  assert.match($('trials').innerHTML,/最长 18秒.*最短的 38秒/)
  $('trialMetric').value='coveredMs'
  $('trialMetric').onchange()
  assert.match($('trials').innerHTML,/工具覆盖的中位数不变/)
  $('lang').onclick()
  assert.match($('trials').innerHTML,/Tool coverage · Median unchanged/)
  action('copy')
  assert.match(clipboard(),/Synthetic example/)
  assert.match(clipboard(),/After last result.*40s.*16s/)
  $('group1').value='1-2'
  $('group1').oninput()
  assert.equal($('trials').hidden,true)
  assert.equal(run('trialResult'),null)
  action('trials')
  assert.match($('groupError').textContent,/only once/)
  $('group1').value='<img onerror=PRIVATE_CANARY>'
  $('group1').oninput()
  action('trials')
  assert.doesNotMatch($('groupError').textContent,/PRIVATE_CANARY/)
  action('pairs')
  assert.match($('view').innerHTML,/Elapsed time fell by 18s/)
  action('repeat')
  assert.doesNotMatch($('view').innerHTML,/PRIVATE_CANARY/)
  assert.equal($('trials').hidden,true)
})

test('personal imports in either comparison mode clear all synthetic groups and results',async()=>{
  const {$,action,run,context,clipboard}=start('compare')
  action('repeat')
  context.local=await parseTrace(file('examples/repeat.jsonl'))
  run('replaceFiles([local],null)')
  assert.equal(run('trialResult'),null)
  assert.equal($('group0').value,'')
  assert.equal($('trials').hidden,true)
  for(const [i,text] of ['1,3,5','2,4,6'].entries()){
    $('group'+i).value=text
    $('group'+i).oninput()
  }
  action('trials')
  assert.equal($('trials').hidden,false)
  assert.match($('trials').innerHTML,/Local only/)
  action('copy')
  assert.doesNotMatch(clipboard(),/Synthetic example|1,3,5|2,4,6/)
  action('pairs')
  action('swap')
  action('repeat')
  assert.equal($('trials').hidden,true)
  assert.equal($('group0').value,'')
  action('clear')
  assert.match($('trials').innerHTML,/Synthetic example/)
  assert.equal(run('demo'),true)
})
