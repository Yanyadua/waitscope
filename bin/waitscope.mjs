#!/usr/bin/env node
import { createReadStream } from 'node:fs'
import { resource } from '../src/resources.mjs'
import { parseArgs } from 'node:util'
import { readTrace, parseTrace } from '../src/trace.mjs'
import { defaultTurn, measure } from '../src/measure.mjs'
import { time, stateName } from '../src/present.mjs'
import { timelineSvg, asJson, summary } from '../src/report.mjs'

const help = `Usage: waitscope [options] <session.jsonl | ->
       waitscope --demo [options]

  --list       All turns in file order, as a tab-separated table
  --json       All projected turns and measurements as JSON
  --svg        One timing diagram as SVG
  --html       One turn in a self-contained interactive HTML report
  --turn N     Select a 1-based turn, including for --json
  --zh         Chinese labels in the summary, SVG and HTML
  --demo       Use the built-in synthetic Codex example
  -h, --help   Show this help
  --version    Show the release version

Without a format flag, write a Markdown summary. Single-turn output
defaults to the longest turn with a positive call span. No auto-discovery,
network access or writes. Redirect stdout to save a report.
`
const errors = {
  arguments: 'Check the arguments. See --help for usage.',
  unsupported: 'No supported turns. Supply one Codex or Claude Code JSONL log.',
  mixed: 'Mixed formats. Use one conversation at a time.',
  tooLarge: 'Input exceeds 256 MiB.',
  tooManyRecords: 'Input exceeds 500,000 records.',
  tooManyCalls: 'Input exceeds 60,000 calls.',
  tooManyTurns: 'Input exceeds 12,000 turns.',
  invalidTurn: 'Turn is outside the available range. Check --list.',
  unreadable: 'Cannot read this input. Check the file and permissions.',
  template: 'Missing report template. Run npm run build.'
}
const flags = Object.fromEntries(['demo','list','json','svg','html','zh','version'].map(k => [k,{type:'boolean'}]))
function argumentsForRun() {
  let args
  try {
    args = parseArgs({ allowPositionals:true, options: {
      ...flags, turn:{ type:'string' }, help:{type:'boolean', short:'h'}
    } })
  } catch { throw new Error('arguments') }
  const {values:v,positionals} = args
  if (v.help || v.version) return v
  if ([v.list,v.json,v.svg,v.html].filter(Boolean).length > 1 ||
    positionals.length !== (v.demo ? 0 : 1) ||
    (v.turn != null && (!/^[1-9]\d*$/.test(v.turn) || v.list))) throw new Error('arguments')
  return { ...v, path: positionals[0] }
}
async function html(trace, index, zh) {
  let source
  try { source = await resource('docs/index.html') } catch { throw new Error('template') }
  const tag = '<script id="initial" type="application/json">null</script>'
  if (!source.includes(tag)) throw new Error('template')
  const payload = JSON.stringify({number:index+1,zh,trace:{...trace,number:index+1,turns:[trace.turns[index]]}})
    .replaceAll('<','\\u003c')
  return source.replace(tag, () => tag.replace('>null<','>' + payload + '<'))
}
function table(trace, zh) {
  const fields = zh ? ['轮次','状态','耗时','配对数','覆盖','并行','最长空档','首个词元'] :
    ['turn','state','elapsed','pairs','covered','parallel','longest_gap','first_token']
  const f = n => time(n,zh)
  return [fields,...trace.turns.map((t,i)=>{
    const s = measure(t)
    return [i+1,s ? stateName(t.state,zh) : (zh ? '时间冲突' : 'unplaced'),
      f(s ? t.ms : t.reportedMs), t.calls.length, f(s?.coveredMs), f(s?.parallelMs),
      f(s ? s.longestGap ? s.longestGap.end - s.longestGap.start : 0 : null),f(t.firstTokenMs)]
  })].map(row=>row.join('\t')).join('\n') + '\n'
}
async function run() {
  const v = argumentsForRun()
  if (v.help) return help
  if (v.version) return JSON.parse(await resource('package.json')).version + '\n'
  const trace = v.demo
    ? await parseTrace(await resource('examples/codex.jsonl'))
    : await readTrace(v.path === '-' ? process.stdin : createReadStream(v.path))
  const index = v.turn == null ? defaultTurn(trace) : Number(v.turn)-1
  if (!trace.turns[index]) throw new Error('invalidTurn')
  if (v.list) return table(trace, v.zh)
  if (v.json) return asJson(trace, v.turn == null ? null : index)
  if (v.svg) return timelineSvg(trace,index,v.zh)
  if (v.html) return html(trace,index,Boolean(v.zh))
  return summary(trace,index,v.zh)
}

process.stdout.on('error', e => {
  if (e.code !== 'EPIPE') process.exitCode = 1
})
try {
  process.stdout.write(await run())
} catch (e) {
  // Do not print stack traces, filenames, flags or JSON snippets on failure.
  const text = Object.hasOwn(errors, e.message) ? errors[e.message] : errors.unreadable
  process.stderr.write('waitscope: ' + text + '\n')
  process.exitCode = e.message === 'arguments' ? 2 : 1
}
