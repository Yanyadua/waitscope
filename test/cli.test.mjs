import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Script } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { parseTrace } from '../src/trace.mjs'
import { timelineSvg, summary } from '../src/report.mjs'
import { runWorker } from '../test-support/browser.mjs'
const root = new URL('../',import.meta.url)
const file = name => readFileSync(new URL(name,root),'utf8')
const invoke = (args,input) => spawnSync(process.execPath,['bin/waitscope.mjs',...args],
  {cwd:fileURLToPath(root),encoding:'utf8',input})
function cli(args,input) {
  const {status,stdout,stderr} = invoke(args,input)
  assert.equal(status,0,stderr)
  assert.equal(stderr,'')
  return stdout
}
function extract(html) {
  const script = html.match(/<script>([\s\S]+?)<\/script>/)[1]
  const hash = createHash('sha256').update(script).digest('base64')
  assert.ok(html.includes("script-src 'sha256-" + hash + "'"))
  new Script(script)
  return script
}
const snapshot = html => JSON.parse(html.match(/type="application\/json">([\s\S]+?)<\/script>/)[1])

test('command line can run on stdin, select a turn and list a session',()=>{
  const sample=file('examples/claude.jsonl')
  assert.match(cli(['-'],sample),/76s of calls fit into 50s/)
  assert.match(cli(['--zh','--turn','2','-'],sample),/第 2 轮/)
  const rows=cli(['examples/codex.jsonl','--list']).trim().split('\n')
  assert.equal(rows.length,4)
  assert.match(rows[1],/120s\t6\t100s\t51s/)
  assert.match(rows[3],/unplaced\t46s/)
  assert.match(cli(['--help']),/Usage/)
  assert.equal(cli(['--version']).trim(),JSON.parse(file('package.json')).version)
})
test('JSON defaults to all turns and supports a one-turn projection',()=>{
  const {turns}=JSON.parse(cli(['--demo','--json']))
  assert.equal(turns.length,3)
  assert.equal(turns[0].stats.sumMs,180000)
  assert.equal(turns[0].stats.longestGapMs,5000)
  assert.equal(turns[2].stats,null)
  const subset=JSON.parse(cli(['--demo','--json','--turn','2'])).turns
  assert.deepEqual(subset,[turns[1]])
})
test('CLI SVG exactly matches the checked-in report and has no remote resources',()=>{
  const svg=cli(['--demo','--svg'])
  assert.equal(svg,file('assets/example.svg'))
  assert.doesNotMatch(svg,/<script|foreignObject|href=|<image|@import/)
  assert.match(svg,/Shell #6 by 50%.*8s less coverage/)
  assert.match(cli(['--demo','--svg','--turn','3']),/Timeline withheld/)
  assert.match(cli(['--demo','--svg','--zh']),/覆盖减少/)
  assert.match(cli(['examples/after.jsonl','--svg']),/40s after the last tool/)
  assert.match(cli(['--demo']),/Selected call.*#6 Shell/)
})
test('HTML holds one selected turn with its original number, locale and no text',()=>{
  const log=file('examples/claude.jsonl').replaceAll('Example','TEST_CANARY').replaceAll('Synthetic','TEST_CANARY')
  const page=cli(['--turn','2','--html','--zh','-'],log)
  assert.doesNotMatch(page,/TEST_CANARY|2026-02-02/)
  assert.equal(extract(page),extract(file('docs/index.html')))
  const shared=snapshot(page)
  assert.equal(shared.trace.turns.length,1)
  assert.equal(shared.trace.turns[0].ms,12000)
  assert.equal(shared.number,2)
  assert.equal(shared.zh,true)
  assert.match(summary(shared.trace,0),/Turn 2/)
  assert.match(timelineSvg(shared.trace,0),/Turn 2/)
})
test('errors omit flag values, filenames and input snippets',()=>{
  const canary='UNPRINTABLE_TEST_CANARY'
  for (const args of [[canary],['--demo','--turn','0'],['--demo','--turn','4'],
    ['--demo','--html','--svg'],['--'+canary],['-'],['--demo',canary],[]]) {
    const result=invoke(args,canary)
    assert.notEqual(result.status,0)
    assert.equal(result.stdout,'')
    assert.doesNotMatch(result.stderr,/UNPRINTABLE_TEST_CANARY|file:\/\/|\/Users\/|node:internal/)
    assert.match(result.stderr,/^waitscope: /)
  }
})
test('demo has a pinned script, disabled connections and no embedded user report',()=>{
  const page=file('docs/index.html')
  const app=extract(page)
  assert.equal(snapshot(page),null)
  assert.match(page,/default-src 'none'/)
  assert.match(page,/connect-src 'none'/)
  assert.doesNotMatch(page,/<script[^>]+src=|<iframe|<img |@import|localStorage|sessionStorage|IndexedDB|WebSocket|sendBeacon|XMLHttpRequest|fetch\(/i)
  assert.doesNotMatch(app,/import\s+\{|__APP__|__DIGEST__/)
})
test('actual bundled browser worker agrees with Node for all fixtures',async ()=>{
  const packed=extract(file('docs/index.html'))
  const src=JSON.parse(packed.match(/^const WORKER = (.+)$/m)[1])
  for (const input of [file('examples/codex.jsonl'),file('examples/claude.jsonl'),file('examples/after.jsonl'),'unknown']) {
    const {result:data}=await runWorker(src,input)
    if (input==='unknown') assert.deepEqual(data,{error:'unsupported'})
    else assert.deepEqual(data.trace,await parseTrace(input))
  }
})

test('the pinned script explains each example and withholds rankings for conflicting clocks',()=>{
  const pages = [
    [file('docs/index.html'),'?lang=en','180s of calls fit into 100s','Check Shell #6 first','Why this recommendation?','Shell #2 · 50%'],
    [file('docs/index.html'),'?example=claude&lang=zh','76秒','判断依据'],
    [file('docs/index.html'),'?example=after&lang=zh','返回后的 40秒','38秒','三行','中位数','判断依据'],
    [file('docs/index.html'),'?example=__proto__','Check Shell #6 first'],
    [cli(['--demo','--turn','2','--html']),'','in sequence','Check the wait for Input #2','Keep safety approvals'],
    [cli(['--demo','--turn','3','--html','--zh']),'','时间记录不一致','核对时间戳'],
    [cli(['examples/after.jsonl','--html']),'?example=codex','40s after the last tool','median time']
  ]
  for (const [page,search,...expected] of pages) {
    const nodes=new Map()
    const document={documentElement:{},addEventListener(){},getElementById(id){
      if(!nodes.has(id)) nodes.set(id,{style:{setProperty(){}},classList:{toggle(){}},addEventListener(){}})
      return nodes.get(id)
    }}
    document.getElementById('initial').textContent=JSON.stringify(snapshot(page))
    new Script(extract(page)).runInNewContext({document,URLSearchParams,location:{search},navigator:{language:'en-US'}})
    const html=nodes.get('instrument').innerHTML
    for(const literal of expected) assert.ok(html.includes(literal),literal)
    if (expected.includes('核对时间戳')) assert.doesNotMatch(html,/id="explain"|data-do="check-call"/)
  }
})
