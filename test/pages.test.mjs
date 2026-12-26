import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Script, createContext } from 'node:vm'
import { parseTrace } from '../src/trace.mjs'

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
    postMessage(blob){this.file=blob}
    send(data){this.onmessage({data})}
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
  action('swap')
  assert.match($('view').innerHTML,/增加 18秒/)
  $('lang').onclick()
  assert.match($('view').innerHTML,/rose by 18s/)
  action('copy')
  assert.match(clipboard(),/Synthetic example/)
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
    let data
    const self={postMessage:msg=>{data=JSON.parse(JSON.stringify(msg))}}
    new Script(worker).runInNewContext({self,TextDecoder})
    await self.onmessage({data:new Blob([raw])})
    if(src) assert.deepEqual(data.trace,await parseTrace(raw))
    else assert.deepEqual(data,{error:'unsupported'})
  }
})
