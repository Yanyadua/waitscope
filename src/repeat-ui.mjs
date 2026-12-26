// Selections are kept only in this tab. A successful import invalidates both
// groups, including any active demonstration. No inputs enter a URL.
let repeated=new URLSearchParams(location.search).get('repeat')==='1'
let trialChoices,trialResult,trialField='afterMs'
const trialData=()=>demo?[REPEATS,REPEATS]:[slots[0].trace,(slots[1]??slots[0]).trace]
function resetTrials() {
  trialChoices=demo?['1,3,5','2,4,6']:['','']
  trialResult=null
  trialField='afterMs'
}
function trialSetup() {
  const traces=trialData()
  const group=i=>{
    const count=traces[i].turns.length
    const where=demo?l('Synthetic log','合成日志'):tag(slots[i]??slots[0])
    return `<label><span><b>${sides[i]}</b> ${where} · ${count} ${l('turns','轮')}</span>
      <input id="group${i}" type="text" autocomplete="off" spellcheck="false" maxlength="4096"
        aria-label="${l('Turn numbers in ','轮次编号 · ')+sides[i]}" placeholder="${l('e.g. ','例如 ')}${i?'2,4,6':'1,3,5'}"></label>`
  }
  return `<section class="groups">
    <p>${l('Pick repeated runs of the same task. Enter at least two turn numbers per group, such as 1,3,5 or 4-6.',
      '选择同一任务的多次运行。每组输入至少两个轮次编号，例如 1,3,5 或 4-6。')}</p>
    <div class="groupInputs">${group(0)}${group(1)}
      <button class="go" data-cmd="trials">${l('Compare groups','比较两组')}</button>
    </div>
    <p class="groupError" id="groupError" role="alert"></p>
  </section>
  <article class="result repeated" id="trials" aria-live="polite" hidden></article>`
}

function trialGraph(r) {
  const scale=Math.max(r.left.max,r.right.max,1)
  const pct=v=>(100*v/scale).toFixed(5)+'%'
  const line=(s,i)=>{
    const points=s.values.length<=60?s.values.map(x=>`<i style="left:${pct(x)}"></i>`).join(''):''
    const extent=`${f(s.min)} – ${f(s.max)}`
    return `<div class="trialLine"><b>${sides[i]}</b><div>
      <span>${s.values.length} ${l('runs','轮')} · ${extent}</span>
      <div class="range" aria-hidden="true">
        <div style="left:${pct(s.min)};width:${pct(s.max-s.min)}"></div>${points}<b style="left:${pct(s.median)}"></b>
      </div></div><strong title="${s.median} ms">${f(s.median)}</strong></div>`
  }
  return `<div class="trialPlot">${line(r.left,0)}${line(r.right,1)}
    <p class="note">${l('Band = observed range. Vertical mark = median. Both scales start at zero.',
      '色带表示最短到最长，竖线表示中位数。两组共用从零开始的刻度。')}</p></div>`
}
function drawTrials() {
  const pane=$('trials')
  pane.hidden=!trialResult
  if (!trialResult) {pane.innerHTML='';return}
  const report=trialResult
  const r=report.rows.find(item=>item.key===trialField)
  const advice=trialFinding(report,trialField,zh)
  const options=report.rows.map(t=>`<option value="${t.key}" ${t===r?'selected':''}>${l(t.en,t.cn)}</option>`).join('')
  const rows=report.rows.map(t=>row(l(t.en,t.cn),t.key,t.left.median,t.right.median,t.change)).join('')
  pane.innerHTML=`<div class="eyeline"><span>${demo?icon('play',14)+l('Synthetic example','合成示例'):icon('lock',15)+l('Local only','仅本机')}</span>
    <select id="trialMetric" aria-label="${l('Measure to investigate','排查指标')}">${options}</select></div>
    <h1>${advice.title}</h1>
    ${trialGraph(r)}
    <section class="compareAdvice"><p>${advice.why}</p><p><b>${l('Next test','下一步')}</b>${advice.next}</p></section>
    ${table(l('Median','中位数'),rows)}
    <p class="note">${l('Each measure has its own median. Medians need not add up. A difference cannot establish a cause.',
      '每项单独取中位数，各阶段中位数不能直接相加。两组差异无法单独证明因果关系。')}</p>
    <div class="follow"><button class="go" data-cmd="copy">${icon('copy',16)}${l('Copy results','复制结果')}</button>
      <button data-cmd="save">${icon('save',16)}${l('Save Markdown','保存 Markdown')}</button>
      <small>${l('Review timings before sharing.','分享前请检查计时信息。')}</small></div>`
  $('trialMetric').onchange=()=>{
    trialField=$('trialMetric').value
    drawTrials()
    $('trialMetric').focus({preventScroll:true})
  }
}
function calculateTrials(){
  const [a,b]=trialData()
  const error=$('groupError')
  error.textContent=''
  trialResult=null
  try {
    trialResult=compareTrials(a,trialChoices[0],b,trialChoices[1])
  } catch (e) {
    const messages={
      numbers:l('Check that all turn numbers exist and ranges run from low to high.','请核对轮次编号是否存在，区间需从小到大。'),
      duplicate:l('A turn may appear only once across both groups.','同一份日志的轮次只能使用一次，不能重复或跨组。'),
      few:l('Select at least two turns for each group.','每组至少选两轮。'),
      source:l('Compare runs from the same client.','请选择同一客户端的两组轮次。'),
      quality:l('Choose completed turns with positive tool coverage and no data warnings. No turns were silently dropped.',
        '请选取有工具覆盖、无数据警告的完整轮次。有不符合条件的轮次，本次未计算。')
    }
    if (!Object.hasOwn(messages,e.message)) throw e
    error.textContent=messages[e.message]
  }
  drawTrials()
}
function setupTrials(){
  for(let i=0;i<2;i++){
    const el=$('group'+i)
    el.value=trialChoices[i]
    el.oninput=()=>{
      trialChoices[i]=el.value
      trialResult=null
      $('groupError').textContent=''
      drawTrials()
    }
    el.onkeydown=event=>{if (event.key==='Enter'&&!event.isComposing) calculateTrials()}
  }
  if (!trialResult&&demo&&trialChoices[0]&&trialChoices[1]) calculateTrials()
  else drawTrials()
}
function compareModes() {
  return `<div class="compareModes" role="group" aria-label="${l('Comparison mode','对比方式')}">
    <button data-cmd="pairs" aria-pressed="${!repeated}">${l('Two turns','两轮对比')}</button>
    <button data-cmd="repeat" aria-pressed="${repeated}">${l('Repeated runs','多轮复测')}</button>
  </div>`
}
