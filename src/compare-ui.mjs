import { readLocalTrace } from './read-local.mjs'

// The two selectors reference projected traces, never File objects or filenames.
// The first personal import always replaces both synthetic sides together.
let slots, demo, worker, target
const sides = ['A','B']
const selectedSide = (trace, index, file) => ({trace,index,file})
const chosenTurn = side => side.trace.turns[side.index]
const tag = side => demo ? l('Sample ','样例 ')+side.file : l('File ','文件 ')+side.file
const reset = () => {
  demo = true
  slots = PRESETS.map((trace,i) => selectedSide(trace,0,i+1))
  resetTrials()
  renderCompare()
}
function replaceFiles(traces, side) {
  // Commit a two-file selection atomically after both workers succeed.
  if (traces.length === 2) {
    slots=traces.map((trace,i)=>selectedSide(trace,0,i+1))
  } else if (!demo && side != null && slots[1-side]) {
    const file = slots[1-side]?.file===1 ? 2 : 1
    slots[side]=selectedSide(traces[0],0,file)
  } else {
    const one=traces[0]
    slots=[selectedSide(one,0,1),one.turns.length>1?selectedSide(one,1,1):null]
  }
  demo=false
  resetTrials()
  renderCompare()
}

const modal=$('modal')
const elapsed = t => t.timing==='events' ? t.ms : null
function pickTurn(side) {
  const {trace,index}=slots[side]
  showDialog(l('Choose a turn for ','选择轮次 · ')+sides[side],`
    <div class="search"><input type="search" id="find" inputmode="numeric" aria-label="${l('Turn number','轮次编号')}" placeholder="${l('Turn number','轮次编号')}">
      <select id="sort" aria-label="${l('Order','排序')}"><option value="index">${l('Log order','文件顺序')}</option><option value="elapsed">${l('Longest first','耗时最长')}</option></select></div>
    <div class="turnList" id="list"></div><div class="pages" id="pages"></div>`)
  const size=20
  let page=Math.floor(index/size)
  let order=trace.turns.map((t,i)=>({i,ms:elapsed(t),count:t.calls.length,state:t.state}))
  function draw() {
    const filter=$('find').value.trim()
    const rows=filter?order.filter(r=>String(r.i+1).startsWith(filter)):order
    const n=Math.ceil(rows.length/size)
    $('list').innerHTML=rows.slice(page*size,page*size+size).map(r=>`<button data-turn="${r.i}" aria-current="${r.i===index}">
      <b>#${r.i+1}</b><span>${r.ms==null?l('Clock conflict','计时冲突'):stateName(r.state,zh)}</span>
      <span>${r.count} ${l('calls','次')}</span><b>${f(r.ms)}</b></button>`).join('') || l('No matching turns','未找到对应轮次')
    $('list').scrollTop=0
    $('pages').innerHTML=n<=1?'':`<button id="earlier" ${page?'':'disabled'}>${l('Previous','上一页')}</button>${page+1} / ${n}<button id="later" ${page+1<n?'':'disabled'}>${l('Next','下一页')}</button>`
    if(n>1) {
      $('earlier').onclick=()=>{page--;draw()}
      $('later').onclick=()=>{page++;draw()}
    }
  }
  $('list').onclick=e=>{
    const row=e.target.closest('button[data-turn]')
    if (!row) return
    slots[side].index=Number(row.dataset.turn)
    modal.close()
    renderCompare()
    $('pick'+side).focus({preventScroll:true})
  }
  $('find').oninput=()=>{page=0;draw()}
  $('sort').onchange=()=>{
    order.sort((x,y)=>$('sort').value==='index'?x.i-y.i:(y.ms??-1)-(x.ms??-1)||x.i-y.i)
    page=0
    draw()
  }
  draw()
  $('list').querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'})
}

function selector(side) {
  const s=slots[side], key=sides[side]
  const change = l('Replace ','更换 ')+key
  const title = s ? tag(s)+' · '+sourceName(s.trace.source) : l('Add second file','添加第二份文件')
  const controls = s ? `<button id="pick${side}" class="turn" aria-haspopup="dialog" data-side="${side}" data-cmd="pick">
    ${zh?'第 '+(s.index+1)+' 轮':'Turn '+(s.index+1)} / ${s.trace.turns.length} ${icon('down',15)}</button>` : ''
  return `<div class="source">
    <b class="letter">${key}</b><div class="sourceName"><small>${title}</small>${controls}</div>
    ${demo?'':`<button class="change" data-cmd="replace" data-side="${side}" aria-label="${change}" title="${change}">${icon('open',19)}</button>`}
  </div>`
}

function chart(report) {
  const max=Math.max(report.a.values.elapsedMs,report.b.values.elapsedMs)
  const scale = ms=> (max ? ms/max*100 : 0).toFixed(6)+'%'
  const axis = max ? Array.from({length:7},(_,i)=>`<span title="${Math.round(max*i/6)} ms">${tick(Math.round(max*i/6),zh)}</span>`).join('') : '<span>0</span>'
  const lane=(s,label)=>{
    const blocks=bands(s.segments,s.values.elapsedMs).filter(r=>r.count>0).map(r=>
      `<i class="${r.count>1?'parallel':'single'}" style="left:${scale(r.start)};width:${scale(r.end-r.start)}"
      title="${f(r.start)} – ${f(r.end)} · ×${r.count}"></i>`).join('')
    return `<div class="compareLane"><b>${label}</b>
      <div class="canvas"><div class="blank" style="width:${scale(s.values.elapsedMs)}"></div>${blocks}</div>
      <strong title="${s.values.elapsedMs} ms">${f(s.values.elapsedMs)}</strong></div>`
  }
  return `<section class="comparison" aria-label="${l('Same time scale, relative to each start','每轮从零开始，时间刻度相同')}">
    <div class="compareLane"><div></div><div class="ticks">${axis}</div></div>
    ${lane(report.a,'A')}${lane(report.b,'B')}
    <div class="legend"><span><i class="single"></i>${l('One call','单个调用')}</span>
      <span><i class="parallel"></i>${l('Parallel','多个调用重叠')}</span>
      <span><i class="empty"></i>${l('Gap','空档')}</span></div></section>`
}
function row(label,field,left,right,delta) {
  const cell=(value,sign=false)=>`<td ${value!=null&&field.endsWith('Ms')?'title="'+value+' ms"':''}>${shownValue(field,value,zh,sign)}</td>`
  return `<tr><th scope="row">${label}</th>${cell(left)}${cell(right)}${cell(delta,true)}</tr>`
}
function table(name, rows) {
  return `<table><thead><tr><th scope="col">${name}</th><th scope="col">A</th><th scope="col">B</th>
    <th scope="col">B − A</th></tr></thead><tbody>${rows}</tbody></table>`
}
function breakdown(report) {
  const {a,b,delta,categories}=report
  const main=measures.map(([k,en,cn])=>row(l(en,cn),k,a.values[k],b.values[k],delta[k])).join('')
  const groups=categories.map(g=>row(`${kindName(g.kind,zh)} <small>${g.first.count} → ${g.second.count}</small>`,
    'sumMs',g.first.sumMs,g.second.sumMs,g.change)).join('')
  return `${table(l('Metric','指标'),main)}
    <p class="note">${l('An interval shared by three calls contributes twice its length to double counting, but only once to parallel time. Dashes mean missing or unreliable values.',
      '三个调用重叠 1 秒，跨度相加会多算 2 秒，并行时长只增加 1 秒。横线表示缺少可靠数值。')}</p>
    ${groups?`<details><summary>${l('Break down call time by category','按工具类型查看调用跨度')}</summary>
      <p class="note">${l('Counts run from A to B. Sums can include overlapping calls. Calls are never matched by content.',
        '箭头前后为 A 和 B 的调用次数。各类型分别累加跨度，可能重叠。不会根据内容匹配调用。')}</p>
      ${table(l('Span sum','跨度总和'),groups)}</details>`:''}`
}

function compareAdvice(report) {
  const finding=explainChanges(report,zh)
  if (!finding) return ''
  const rows=phaseChanges(report).map(r=>row(l(r.en,r.cn),r.key,r.left,r.right,r.change)).join('')
  return `<section class="compareAdvice">
    <p>${finding.why}</p><p><b>${l('Next test','下一步')}</b>${finding.next}</p>
    <details><summary>${l('Show the four parts of elapsed time','按四个阶段核对差值')}</summary>
      ${table(l('Phase','阶段'),rows)}
      <p class="note">${l('The four differences add up to the change in elapsed time before rounding. Two runs alone cannot establish a cause.',
      '按毫秒相加，四项差值等于整轮耗时变化。两次运行本身无法证明原因。')}</p>
    </details></section>`
}

function findings(report) {
  const {a,b,delta,status}=report
  const labels=[a,b].map((s,i)=>sides[i]+' · '+stateName(s.state,zh)).join('　')
  const changes=l('Change in coverage ','覆盖变化 ')+shownValue('coveredMs',delta.coveredMs,zh,true)+
    l(' and in gaps ','，空档变化 ')+shownValue('uncoveredMs',delta.uncoveredMs,zh,true)
  const sum=shownValue('sumMs',delta.sumMs,zh,true)
  const extra=shownValue('excessMs',delta.excessMs,zh,true)
  const lead=status==='complete' && delta.sumMs*delta.coveredMs<0 ?
    l(`Sum of call spans ${sum}. Double counting from overlaps ${extra}. Subtracting the overlaps reverses the trend.`,
      `调用跨度总和 ${sum}，其中重复计算的时间 ${extra}。扣除重叠后，工具覆盖变化为 ${shownValue('coveredMs',delta.coveredMs,zh,true)}。`):changes
  const notes=comparisonNotes(report,zh)
  return `<div class="eyeline"><span>${demo?icon('play',14)+l('Synthetic example','合成示例'):icon('lock',15)+l('Local only','仅本机')}</span><small>${labels}</small></div>
    <h1>${comparisonTitle(report,zh)}</h1>
    ${notes.length?`<div role="note" class="warning">${notes.join(' ')}</div>`:''}
    ${status!=='unplaced'?`<p class="lead">${lead}</p>${chart(report)}`:
      `<p class="note">${l('Reported totals','客户端报告用时')}　A ${f(a.reportedMs)}　B ${f(b.reportedMs)}</p>`}
    ${compareAdvice(report)}
    ${breakdown(report)}
    <div class="follow">
      <button class="go" data-cmd="copy">${icon('copy',16)}${l('Copy comparison','复制对比结果')}</button>
      <button data-cmd="save">${icon('save',16)}${l('Save Markdown','保存 Markdown')}</button>
      <small>${l('Review timings before sharing.','分享前请检查计时信息。')}</small>
    </div>`
}

function reportForSlots() {
  return compareTurns(slots[0].trace,slots[0].index,slots[1].trace,slots[1].index)
}
function renderCompare() {
  document.title=repeated?l('Repeated runs · Waitscope','多轮复测 · Waitscope'):l('Compare turns · Waitscope','对比两轮会话 · Waitscope')
  navigation(l('Compare','会话对比'),`<button id="help">${l('Help','说明')}</button>`,renderCompare)
  $('help').onclick=help
  const complete=slots.every(Boolean)
  $('view').innerHTML=`<div class="compareTools"><button class="go" data-cmd="open">${icon('open')}${l('Open logs','打开日志')}</button>
    ${demo?'':`<button data-cmd="clear">${icon('close')}${l('Clear logs','清空日志')}</button>`}
    ${compareModes()}
    <a class="home" href="${appLink()}" target="_blank" rel="noreferrer">${l('Single turn','单轮分析')}${icon('link',15)}</a></div>
    ${repeated?trialSetup():`<div class="sources">${selector(0)}
      <button class="swap" data-cmd="swap" ${complete?'':'disabled'} aria-label="${l('Swap A and B','交换 A 和 B')}" title="${l('Swap A and B','交换 A 和 B')}">⇄</button>
      ${selector(1)}</div>
    <article class="result">${complete?findings(reportForSlots()):
      `<h2>${l('One turn loaded. Choose a second log.','只读到一轮，请再选一份日志。')}</h2>
      <button class="go" data-cmd="replace" data-side="1">${l('Open file B','打开文件 B')}</button>`}</article>`}
    <footer><span>${icon('lock',15)}${l('Files stay in this tab. No assumptions about causes.','文件仅在当前标签页处理。用时差异不能直接归因。')}</span>
    ${/^https?:$/.test(location.protocol)?`<a href="./index.html" download="waitscope-compare.html">${l('Save offline app','保存离线版')}</a>`:''}
    ${external(feedback,l('Give feedback','反馈体验'))}</footer>`
  if (repeated) setupTrials()
}

function help() {
  const body=[
    l('Look for a JSONL log in <code>~/.codex/sessions/</code> by date or <code>~/.claude/projects/</code> by project. Only files you select are read. For offline use, save the app before opening any logs.',
      'Codex 日志通常按日期放在 <code>~/.codex/sessions/</code>，Claude Code 日志按项目放在 <code>~/.claude/projects/</code>。只读取你选中的 JSONL 文件。需要离线使用时，先保存网页，再断网打开日志。'),
    l('Drop one or two JSONL logs. One file selects its first two turns. Two files select the first turn in each. Use the turn menus to compare the same task. Choose A and B yourself. No matching by prompts or call IDs.',
      '拖入一份 JSONL 时默认选择前两轮。拖入两份则分别选择第一轮。用轮次菜单选出相同任务。不会按对话、命令或调用标识自动匹配。'),
    l('For repeated runs, select at least two complete turns per group. With one file choose disjoint numbers, or use separate files for A and B. Keep the task and model fixed.',
      '多轮复测时，每组至少选两轮完整记录。一份文件中选择互不重复的编号，或分别导入 A 和 B 的文件。尽量保持模型和任务一致。'),
    l('The clock starts at zero in each row. The change is B minus A. Elapsed time equals tool coverage plus time without a paired call. Coverage equals the sum of spans minus double counting.',
      '每轮从零开始，用同一刻度绘制，变化量按 B 减 A 计算。整轮用时等于调用覆盖加空档，覆盖等于跨度总和减去重复计时。'),
    l('A gap may include model work, human input or missing records. A shorter turn alone cannot prove a prompt change worked. Compare repeated runs of the same task.',
      '空档可能包含模型处理、等待输入或缺失的记录。仅一次耗时下降无法证明提示词更有效，建议对同一任务重复测试。'),
    l('Each file is limited to 256 MiB and processed locally. Clear logs to discard the imported projections. The offline app contains only synthetic examples. Copy or save a report to export aggregate timing and category counts.',
      '每个文件上限 256 MiB，仅本地处理。清空日志会丢弃导入的统计。离线程序只带合成样例。导出的摘要包含聚合计时、各类工具调用次数、来源、轮次和数据提示。')
  ]
  showDialog(l('How to compare','如何对比'),body.map(p=>'<p>'+p+'</p>').join(''))
}

function stop() {
  worker?.terminate()
  worker=null
}
function loadError(code) {
  const messages = {
    tooLarge:l('Each file must be at most 256 MiB.','每份文件不能超过 256 MiB。'),
    mixed:l('Use separate files for Codex and Claude Code.','Codex 和 Claude Code 日志需要分文件导入。'),
    unsupported:l('No supported turns. Choose a Codex or Claude Code JSONL log.','未找到可用轮次，请选择 Codex 或 Claude Code 的 JSONL 文件。'),
    unreadable:l('Cannot read this file locally. Try a different log.','本机读取失败，请换一份日志。'),
    count:l('Choose one or two JSONL files.','请选择一至两份 JSONL 日志。')
  }
  showDialog(l('Could not import logs','导入失败'),'<p>'+(messages[code]||l('Too many events. Try a shorter log.','记录数量超过上限，请换一个较短的会话。'))+'</p>')
}
function openFiles(files,side=null) {
  stop()
  if(!files.length) return
  if(files.length>2 || (side!=null && files.length!==1)) return loadError('count')
  if(files.some(file=>file.size>MAX_BYTES)) return loadError('tooLarge')
  const results=[]
  showDialog(l('Reading locally','正在本机读取'),`<progress id="load" max="100" value="0"></progress><p>${l('Close to cancel.','关闭窗口可取消。')}</p>`)
  function nextFile() {
    try {
      const active=worker=readLocalTrace(files[results.length],WORKER,data=>{
        if(worker!==active || !modal.open) return
        if(data.progress!=null) {
          $('load').value=Math.floor((results.length*100+data.progress)/files.length)
          return
        }
        stop()
        if(data.error) return loadError(data.error)
        results.push(data.trace)
        if(results.length<files.length) return nextFile()
        modal.close()
        replaceFiles(results,side)
        announce(l('Log data ready','日志已载入'))
      })
    } catch {
      stop()
      loadError('unreadable')
    }
  }
  nextFile()
}

function currentSummary() {
  return repeated ? trialSummary(trialResult,trialField,zh,demo) : comparisonSummary(reportForSlots(),zh,demo)
}
function saveSummary() {
  const report=currentSummary()
  const href=URL.createObjectURL(new Blob([report],{type:'text/markdown;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=href
  link.download=repeated?'waitscope-repeated.md':'waitscope-compare.md'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(href),10000)
}

modal.addEventListener('close',()=>{
  if(!modal.open) { stop(); modal.replaceChildren() }
})
$('view').addEventListener('click',event=>{
  const btn=event.target.closest('button[data-cmd]')
  if(!btn || btn.disabled) return
  switch(btn.dataset.cmd) {
    case 'pairs':case 'repeat':
      repeated=btn.dataset.cmd==='repeat'
      renderCompare()
      document.querySelector('[data-cmd="'+btn.dataset.cmd+'"]').focus({preventScroll:true})
      break
    case 'trials': calculateTrials(); break
    case 'open':
    case 'replace':
      target=btn.dataset.side==null?null:Number(btn.dataset.side)
      $('file').multiple=target==null
      $('file').click()
      break
    case 'clear': stop(); reset(); announce(l('Logs cleared','已清空日志')); break
    case 'swap':
      slots.reverse()
      if (!demo) resetTrials()
      renderCompare()
      document.querySelector('.swap').focus({preventScroll:true})
      announce(l('Swapped A and B','已交换 A 和 B')); break
    case 'pick': pickTurn(Number(btn.dataset.side)); break
    case 'copy': copyText(currentSummary(),l('Copy comparison','复制对比结果')); break
    case 'save': saveSummary(); break
  }
})
$('file').addEventListener('change',event=>{
  const files=Array.from(event.target.files)
  event.target.value=''
  openFiles(files,target)
})
document.addEventListener('dragover',e=>{
  if(e.dataTransfer.types.includes('Files')) {
    e.preventDefault()
    if(!modal.open) document.body.classList.add('dropping')
  }
})
document.addEventListener('dragleave',e=>{
  if(!e.relatedTarget) document.body.classList.remove('dropping')
})
document.addEventListener('drop',e=>{
  e.preventDefault()
  document.body.classList.remove('dropping')
  if(!modal.open) openFiles(Array.from(e.dataTransfer.files))
})
reset()
