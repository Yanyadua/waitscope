import { measure, longestCall, shorten, defaultTurn } from './measure.mjs'
import { time, bands, tick, sourceName, headline, kindName, kinds, mark, stateName } from './present.mjs'
import { timelineSvg, summary } from './report.mjs'
import { icon } from './icons.mjs'
import { readLocalTrace } from './read-local.mjs'
import { diagnoseTurn } from './diagnose.mjs'
import { describeFinding } from './insight.mjs'

// DEMOS, WORKER and MAX_BYTES are compiled into this file by scripts/build.mjs.
// Only fixed labels, icons and projected numeric measurements enter the DOM.
const $ = id => document.getElementById(id)
const options = new URLSearchParams(location.search)
const shared = JSON.parse($('initial').textContent)
const launch = Object.hasOwn(DEMOS,options.get('example')) ? options.get('example') : 'codex'
let zh = options.has('lang') ? options.get('lang') === 'zh' : (shared?.zh ?? /^zh/i.test(navigator.language))
let mode = shared ? 'shared' : launch
let local = null, trace, index, t, stats, decision, selected, cut, rowStart, worker
let viewRange = 'time'
const l = (en, cn) => zh ? cn : en
const f = n => time(n, zh)
const kind = c => kindName(c.kind, zh)
const number = i => mode === 'shared' ? shared.number : i + 1
const turnName = i => l('Turn ' + number(i), '第 ' + number(i) + ' 轮')
const repoURL = 'https://github.com/Yanyadua/waitscope'
const external = (url, label) => `<a target="_blank" rel="noopener noreferrer" href="${url}">${label}${icon('link', 14)}</a>`
const labels = {
  invalidJson: ['Invalid JSON records skipped', '跳过无效 JSON 行'],
  longLine: ['Oversize records skipped', '跳过过长的行'],
  timestamp: ['Missing or invalid timestamps', '时间戳无效或缺失'],
  duplicate: ['Repeated call IDs', '调用标识重复'],
  missingId: ['Missing or invalid call IDs', '调用标识无效或缺失'],
  pending: ['Calls without an end excluded', '无结果的调用已排除'],
  orphan: ['Results without a call excluded', '无起点的返回已排除'],
  reversed: ['Negative intervals excluded', '负时长区间已排除'],
  outside: ['Calls outside this turn excluded', '越界调用已排除'],
  outOfOrder: ['Out-of-order events', '时间戳逆序'],
  clock: ['Event times and client clock disagree', '事件时间与客户端计时冲突'],
  missingStart: ['Missing turn start', '缺少轮次起始事件'],
  turnId: ['Mismatched turn ID', '轮次标识不匹配'],
  fallback: ['Used native tool events', '采用原生工具事件'],
  instant: ['Same-time pairs add no coverage', '起止同刻的调用未计时'],
  timerLonger: ['Reported timers exceed event spans', '工具自报时间超出事件跨度']
}
function warnings() {
  const notes = []
  for (const [bag, prefix] of [[trace.warnings, l('File', '文件')], [t.warnings, l('Turn', '本轮')]]) {
    for (const [code, n] of Object.entries(bag)) notes.push(prefix + ' / ' + l(...labels[code]) + ' × ' + n)
  }
  if (t.state !== 'complete') notes.push(l('Measured through the last available event.', '仅计至最后一个可用事件。'))
  return notes.length ? `<div class="warnings">${icon('alert')}<div>${notes.join(' &nbsp; · &nbsp; ')}</div></div>` : ''
}
function pickTurn(i) {
  index = i
  t = trace.turns[index]
  stats = measure(t)
  decision = diagnoseTurn(t,stats,trace.warnings)
  selected = decision.best?.index ?? longestCall(t)
  cut = 50
  rowStart = Math.floor(Math.max(0, selected) / perPage) * perPage
  viewRange = 'time'
  render()
}
function use(which) {
  mode = which
  trace = which === 'local' ? local : which === 'shared' ? shared.trace : DEMOS[which]
  $('notice').hidden = true
  pickTurn(defaultTurn(trace))
}
function analysisView(finding) {
  const {parts,best,longest,focus,type}=decision
  const cols = parts?[
    [l('Before the first call','首次调用前'), parts.beforeMs, 'before'],
    [l('Covered by calls','调用覆盖'), parts.coveredMs, 'tool'],
    [l('Between calls','调用之间'), parts.betweenMs, 'between'],
    [l('After the last result','末次返回后'), parts.afterMs, 'after']
  ]:[]
  const which = (type==='overlap'?'tool':type)
  const legend=cols.map(([name,ms,id])=>`<div class="part ${id===which?'accent':''}"><span>${name}</span><b title="${ms} ms">${f(ms)}</b>
    <div aria-hidden="true"><i style="width:${left(ms)}%"></i></div></div>`).join('')
  const selection=i=>`<button data-do="check-call" data-index="${i}">${icon('sliders',15)}${kind(t.calls[i])} #${i+1} · 50%</button>`
  const button=type==='tool' ? selection(best.index)+(best.index===longest.index?'':selection(longest.index)) : ''
  const additional=focus?l(`The highlighted gap runs from ${f(focus.start)} to ${f(focus.end)}.`,
    `时间轴标出的空档从 ${f(focus.start)} 到 ${f(focus.end)}。`):''
  const basis=parts?l('When gaps exceed coverage, compare time before, between and after calls. Otherwise rank calls by the drop in coverage when halved, one at a time.',
      '空档超过工具覆盖时，比较首次调用前、调用之间、末次返回后三段总时长。否则按单独减半后覆盖减少量排名。'):''
  return `<section class="insight" aria-label="${l('Where to investigate','排查建议')}">
    <p>${finding.why}</p>
    <div class="verify"><strong>${l('Next test','下一步')}</strong><span>${finding.next}</span></div>
    ${finding.test?`<div class="verify"><strong>${l('Check','看结果')}</strong><span>${finding.test} ${external('https://yanyadua.github.io/waitscope/compare/?repeat=1&amp;lang='+(zh?'zh':'en'),l('Try with synthetic data','试试多轮复测示例'))}</span></div>`:''}
    ${parts?`<div class="explainLine">${button}
      <details id="explain"><summary>${l('Why this recommendation?','判断依据')}</summary>
        <div class="phaseParts">${legend}</div>
        ${additional?`<p>${additional}</p>`:''}
        <p>${basis} ${finding.limit}</p>
      </details>
    </div>`:''}
  </section>`
}

function render() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  document.title = l('Waitscope · Codex and Claude Code turn profiler', 'Waitscope · Codex 和 Claude Code 耗时分析')
  $('top').innerHTML = `<div class="wrap nav">
    <div class="brand"><svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">${mark}</svg><span>Waitscope<small>${l('Local profiler for Codex & Claude Code','Codex 与 Claude Code 本地耗时分析')}</small></span></div>
    <div class="navlinks">
      <button data-do="help" class="help" aria-label="${l('How it works','使用方法')}">${icon('help',18)}<span>${l('How it works','使用方法')}</span></button>
      <button data-do="locale" lang="${zh ? 'en' : 'zh-CN'}">${l('中文','English')}</button>
      <div class="repo">${external(repoURL, 'GitHub')}</div>
    </div>
    <button class="primary" data-do="open">${icon('open')}${l('Open log', '打开日志')}</button>
  </div>`
  const modes = {codex: l('Codex demo','Codex 示例'), after:l('After the last tool','末次返回后示例'), claude: l('Claude Code demo','Claude Code 示例')}
  if (shared) modes.shared = l('Saved report', '离线报告')
  if (local) modes.local = l('Local ', '本地 ') + sourceName(local.source)
  const selects = Object.entries(modes).map(([value, text]) =>
    `<option value="${value}" ${value === mode ? 'selected' : ''}>${text}</option>`).join('')
  const range = trace.turns.length > 1 ? l(' of ', ' / ') + trace.turns.length : ''
  $('controls').innerHTML = `<div class="toolbar">
    <div class="select source">
      ${icon(mode === 'local' ? 'lock' : mode === 'shared' ? 'chart' : 'play',15)}
      <span>${modes[mode]}</span>${icon('down',15)}
      <select id="mode" aria-label="${l('Data source','数据来源')}">${selects}</select>
    </div>
    <div class="turns">
      <button data-do="prev" aria-label="${l('Previous turn','上一轮')}" ${!index?'disabled':''}>${icon('prev',16)}</button>
      <button class="select choose" data-do="overview" aria-haspopup="dialog">
        <span>${turnName(index)}<span class="muted">${range}</span></span>${icon('down',14)}
      </button>
      <button data-do="next" aria-label="${l('Next turn','下一轮')}" ${index+1===trace.turns.length?'disabled':''}>${icon('next',16)}</button>
    </div>
    ${local ? `<button data-do="forget" class="forget">${icon('close',15)}${l('Clear log','清除日志')}</button>` : ''}
    <div class="actions">
      <button data-do="copy" id="copy">${icon('copy',16)}<span>${l('Copy summary','复制摘要')}</span></button>
      <button data-do="save">${icon('save',16)}<span>${l('Save SVG','保存 SVG')}</span></button>
    </div>
  </div>`
  const finding=describeFinding(decision,zh,f,k=>kindName(k,zh))
  const description = stats ? l('Elapsed ','总用时 ')+'<b>'+f(t.ms)+'</b> · '+headline(t,stats,zh) :
    l(`The client reported <b>${f(t.reportedMs)}</b>. The event timestamps span <b>${f(t.observedMs)}</b>.`,
      `客户端报告时长 <b>${f(t.reportedMs)}</b>。事件时间戳跨度 <b>${f(t.observedMs)}</b>。`)
  $('instrument').innerHTML = `<div class="intro"><div><h1>${finding.title}</h1><p>${description}</p></div>
    <div class="state">${sourceName(trace.source)}<span></span>${stateName(t.state,zh)}</div></div>
    ${warnings()}${analysisView(finding)}${stats ? chart() : conflict()}
    <div id="detail"></div>
    <div class="facts">${details()}</div>`
  if (stats) drawRows()
  $('foot').innerHTML = `<div class="privacy">${icon('lock',15)}<span>${l('Files stay in this tab. Drop a Codex or Claude Code .jsonl here.', '文件仅在本页处理。可拖入 Codex 或 Claude Code 的 .jsonl 文件。')}</span></div>
    <div class="footlinks"><button data-do="paste">${l('Paste JSONL','粘贴 JSONL')}</button>${external(repoURL + '/releases/latest/download/waitscope.html', l('Offline HTML','离线版'))}${external(repoURL,'GitHub')}</div>`
  $('drop').innerHTML = `${icon('open',38)} ${l('Drop one .jsonl file to inspect it locally','松开以在本地分析一个 .jsonl 文件')}`
}
function details() {
  const facts = [[l('Paired calls','配对调用'),t.calls.length]]
  if (stats) {
    facts.push([l('Peak concurrency', '并发峰值'),stats.peak],
      [l('Uncovered', '无调用覆盖'), f(stats.uncoveredMs)],
      [l('Longest gap', '最长空档'), f(stats.longestGap ? stats.longestGap.end-stats.longestGap.start : 0)])
  }
  if (t.firstTokenMs != null) facts.push([l('First token', '首个词元'), f(t.firstTokenMs)])
  return facts.map(([title,value]) => `<span>${title} <b>${value}</b></span>`).join('')
}
function conflict() {
  const timers = t.calls.filter(c => c.wallMs != null)
  return `<div class="empty">
    <h2>${l('Timeline unavailable', '无法定位时间轴')}</h2>
    <p>${l('A replayed log or a missing turn boundary can distort timestamps. Overlap and what-if calculations are disabled for this turn.', '重写的日志或缺失的轮次边界可能导致时间失真。此轮不计算重叠时长，也不做缩时模拟。')}</p>
    ${timers.length ? `<p>${l('Reported tool timers, longest first (up to 8)', '工具自报时长，按耗时列出前八项')}</p>
      <div class="timers">${timers.sort((a,b)=>b.wallMs-a.wallMs).slice(0,8).map(c=>`<span>${kind(c)} <b>${f(c.wallMs)}</b></span>`).join('')}</div>` : ''}
    </div>`
}
const left = n => n * 100 / (t.ms || 1)
const position = (a,b) => `left:${left(a)}%;width:${left(b-a)}%`
function chart() {
  const ticks = []
  for (let i = 0; i <= 6; i++) {
    if (i && !t.ms) break
    const n = Math.round(t.ms * i / 6)
    ticks.push(`<span style="left:${i*100/6}%" title="${n} ms">${tick(n,zh)}</span>`)
  }
  const cover = bands(stats.segments, t.ms).map(s => !s.count ? '' :
    `<i class="${s.count>1 ? 'overlap' : 'single'}" style="${position(s.start,s.end)}" title="${f(s.start)} – ${f(s.end)} · ×${s.count}"></i>`).join('')
  const focus=decision.focus
  const highlight=focus?`<i class="investigate" style="${position(focus.start,focus.end)}" title="${f(focus.start)} – ${f(focus.end)}"></i>`:''
  return `<section class="chart" aria-label="${l('Call timeline', '调用时间轴')}">
    <div class="ruler lane"><div></div><div class="ticks">${ticks.join('')}</div><div class="colname">${viewRange === 'solo' ? l('Solo','独占') : l('Span','跨度')}</div></div>
    <div class="lane union">
      <span class="key">${icon('wave',18)}${l('Coverage','调用覆盖')}</span>
      <div class="coverage">${cover}${highlight}<div id="released"></div></div><b>${f(stats.coveredMs)}</b>
    </div>
    <div id="rows"></div>
    <div class="legend">
      <span><i class="single"></i>${l('One call','单个调用')}</span>
      <span><i class="overlap"></i>${l('Parallel calls','并行调用')}</span>
      ${focus?`<span><i class="investigate"></i>${l('Check this gap','建议排查')}</span>`:''}
      <span><i class="blank"></i>${l('No paired call','无配对调用')}</span>
      ${t.calls.length>1 ? `<button data-do="order">${icon('plan',15)}${viewRange === 'time' ? l('Sort by solo time','按独占时长排序') : l('Sort by start','按起点排序')}</button>` : ''}
    </div>
    <div id="pages"></div>
    </section>`
}
function order() {
  const items = t.calls.map((_,i)=>i)
  if (viewRange === 'solo') items.sort((a,b)=>stats.solo[b]-stats.solo[a])
  return items
}
const perPage = 12
function drawRows() {
  const list = order().slice(rowStart,rowStart+perPage)
  $('rows').innerHTML = list.map(i => {
    const c = t.calls[i], long = c.end - c.start
    const label = `${kind(c)} #${i+1}, ${f(c.start)} – ${f(c.end)}, ${f(long)}, ${l('solo','独占')} ${f(stats.solo[i])}`
    return `<button class="lane row" data-row="${i}" style="--bar:${kinds[c.kind][2]}" title="${label}" aria-label="${label}" aria-pressed="${i===selected}" ${long ? '' : 'disabled'}>
      <span class="key">${icon(c.kind,17)}${kind(c)}<small>${i+1}</small></span>
      <span class="track"><i class="bar" style="${position(c.start,c.end)}"></i>${i===selected ? '<i id="tail"></i>':''}</span>
      <b>${f(viewRange === 'solo' ? stats.solo[i] : long)}</b>
    </button>`
  }).join('')
  if (!list.length) $('rows').innerHTML = `<p class="none">${l('No matching call and result pairs. Try a different turn.', '没有成对的工具记录。可以切换到其他轮次。')}</p>`
  $('pages').innerHTML = t.calls.length > perPage
    ? `<div class="paginator"><button data-do="back" ${rowStart?'':'disabled'}>${icon('prev')}${l('Previous','上页')}</button>
      <span>${rowStart+1}–${rowStart+list.length} / ${t.calls.length}</span>
      <button data-do="forward" ${rowStart+list.length<t.calls.length?'':'disabled'}>${l('Next','下页')}${icon('next')}</button></div>` : ''
  drawDetail()
}
function drawDetail() {
  if (selected < 0) {
    $('detail').innerHTML = `<div class="empty"><p>${l('No call has a positive span. The time outside paired calls is unclassified.', '没有测得正时长的调用，未被调用覆盖的时间无法归因。')}</p></div>`
    return
  }
  const c = t.calls[selected], label = kind(c) + ' #' + (selected+1)
  $('detail').innerHTML = `<div class="detailpane">
    <div class="adjust">
      <label for="cut">${icon('sliders',18)}${l('Shorten ','缩短 ')}${label}<output id="pct" for="cut"></output></label>
      <input type="range" id="cut" min="0" max="100" step="1" value="${cut}">
      <div class="ends"><span>${l('Original','原始')} ${f(c.end-c.start)}</span><span>${l('Remove call','移除调用')}</span></div>
    </div>
    <div class="result" aria-live="polite"><div id="outcome"></div><div id="reason"></div></div>
    <div class="selection">
      <span>${f(c.start)} – ${f(c.end)}</span>
      <span>${l('Solo','独占')} <b>${f(stats.solo[selected])}</b></span>
      ${c.wallMs == null ? '' : `<span title="${l('Separate Wall time from the response header','工具返回头中的独立 Wall time')}">${l('Tool timer','工具自报')} <b>${f(c.wallMs)}</b></span>`}
      ${c.wallMs == null ? '' : `<span>${l('Span − timer','跨度减计时')} <b>${c.wallMs > c.end-c.start ? '−' : ''}${f(Math.abs(c.end-c.start-c.wallMs))}</b></span>`}
      <button data-do="help">${l('How to read this','这些数值的含义')}${icon('help',15)}</button>
    </div>
  </div>`
  simulate()
}
function simulate() {
  const c = t.calls[selected], s = shorten(t,stats,selected,cut)
  $('pct').textContent = cut + '%'
  $('cut').style.setProperty('--pct', cut + '%')
  if ($('tail')) $('tail').style.cssText = position(s.newEnd,c.end)
  $('released').innerHTML = bands(s.released, t.ms).map(r => `<i style="${position(r.start,r.end)}" title="${f(r.start)} – ${f(r.end)}"></i>`).join('')
  const delta = '<strong>' + f(s.freedMs) + '</strong>'
  $('outcome').classList.toggle('positive', s.freedMs > 0)
  $('outcome').innerHTML = l(delta + ' less coverage', '覆盖减少 ' + delta) +
    `<span>${f(stats.coveredMs)} → ${f(s.afterMs)}</span>`
  $('reason').textContent = l(
    'Trim ' + f(s.cutMs) + ' from the end. Other calls still cover ' + f(s.maskedMs) + ' of that time. Starts stay fixed.',
    '从末尾裁去 ' + f(s.cutMs) + '，其中 ' + f(s.maskedMs) + ' 仍有其他调用。各调用起点不变。')
}

// Keep the overview lightweight. Never retain the per-call sweep for every turn.
function overview() {
  const list = trace.turns.map((tr,i) => {
    const s = measure(tr)
    return {
      i, elapsed: s ? tr.ms : tr.reportedMs, cover: s?.coveredMs ?? null,
      gap: s ? s.longestGap ? s.longestGap.end-s.longestGap.start : 0 : null,
      peak: s?.peak ?? null, note: tr.timing !== 'events' || tr.state !== 'complete' || Object.keys(tr.warnings).length
    }
  })
  const pageSize = 30
  let page = Math.floor(index / pageSize)
  dialog(l('Choose a turn', '选择轮次'), `<div class="sorter">
    <span>${trace.turns.length}${l(' turns', ' 轮')}</span>
    <label>${l('Sort by', '排序方式')}
      <select id="sort">
        <option value="i">${l('Log order', '日志顺序')}</option>
        <option value="elapsed">${l('Longest turn', '轮次耗时')}</option>
        <option value="gap">${l('Longest gap', '最长空档')}</option>
        <option value="cover">${l('Most coverage', '调用覆盖')}</option>
      </select>
    </label></div>
    <div class="mini headerow"><span>${l('Turn','轮次')}</span><span>${l('Elapsed','耗时')}</span><span>${l('Covered','覆盖')}</span><span>${l('Max gap','最大空档')}</span></div>
    <div id="overview"></div>
    <div id="more-turns" class="paginator"></div>
    <p class="hint">${l('A warning means this turn has data notes. Dashes mark unreliable intervals.', '警告标记表示这轮有数据提示。时间不可靠的区间会显示为横线。')}</p>`)
  function rows() {
    const start = page * pageSize
    $('overview').innerHTML = list.slice(start,start+pageSize).map(r=>`
      <button class="mini" data-turn="${r.i}" aria-current="${r.i===index}">
        <span>${number(r.i)}${r.note?icon('alert',14):''}</span><span>${f(r.elapsed)}</span>
        <span>${f(r.cover)}</span><span>${f(r.gap)}</span>
      </button>`).join('')
    if (list.length > pageSize) {
      $('more-turns').innerHTML = `<button id="earlier" ${page?'':'disabled'}>${l('Previous','上一页')}</button>
        <span>${page+1} / ${Math.ceil(list.length/pageSize)}</span>
        <button id="later" ${start+pageSize<list.length?'':'disabled'}>${l('Next','下一页')}</button>`
      $('earlier').onclick = () => { page--; rows() }
      $('later').onclick = () => { page++; rows() }
    }
    $('overview').scrollTop = 0
  }
  $('sort').onchange = e => {
    const by = e.target.value
    list.sort((a,b)=>by==='i' ? a.i-b.i : (b[by] ?? -1)-(a[by] ?? -1) || a.i-b.i)
    page = 0
    rows()
  }
  rows()
  $('overview').querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'})
}

function dialog(title, content) {
  const el = $('dialog')
  el.innerHTML = `<div class="dialog-top"><h2 id="dialog-title">${title}</h2>
    <button data-do="close" aria-label="${l('Close','关闭')}">${icon('close',21)}</button></div>${content}`
  if (!el.open) el.showModal()
}
function help() {
  const items = [
    [l('Open one conversation','打开一个会话'),
      l('Choose a .jsonl file or drag it onto this page. A turn ends at its recorded finish or the last observed event. Gaps between turns are excluded.', '选择或拖入一个 .jsonl 文件。每轮止于结束事件或最后一条可用记录，轮次间的空档不计入本轮。')],
    [l('Find your file','常见的文件位置'), '<code>~/.codex/sessions/…/rollout-*.jsonl</code><br><code>~/.claude/projects/…/*.jsonl</code>'],
    [l('How to read the recommendation','怎样看排查建议'),
      l('Local rules compare the parts of a turn and simulate cutting each call in half. The teal gap marks where to look. A recorded final reply may come after streaming has started. Repeat one change at a time to test a hypothesis.',
        '本地规则会比较各段时间，并逐个模拟把调用缩短一半。青绿色空档是建议先查的位置。最终回复写入日志时，流式输出可能已经开始。验证推测时，每次只改一个条件。')],
    [l('Read the ruler','看懂时间轴'),
      l('Each bar runs from a tool call to its matching result. Coverage counts a moment only once. The striped section at the top means at least two calls were open. A gap has no known cause. Call spans can include approval and queue time.', '每根色条从工具发起延伸至结果返回。覆盖时间按并集合并，顶部斜纹表示多个调用同时处于打开状态。空档原因未知。调用跨度可能包含审批和排队。')],
    [l('Select a call and drag','选择调用并拖动滑块'),
      l('Solo time is covered only by that call. The slider trims its striped tail while every start stays fixed. Gold marks time that would become uncovered. Only newly uncovered time changes the total. This cannot predict actual speedups or dependency changes.', '独占时间指仅此调用处于打开状态的时间。滑块裁去条形末尾的斜纹区，其他调用的起点不变。金色标出新增空档。只有新增空档会改变覆盖总时长，不能据此预测实际加速或依赖变化。')],
    [l('Independent clocks','独立计时'),
      l('The Codex tool timer is the Wall time in a recognized response header. First token is the client’s time_to_first_token_ms. Neither is added to coverage. The difference between clocks has no known cause. Replayed timestamps can be unreliable.', '工具自报时长来自可识别的 Codex 响应头 Wall time。首个词元时间来自客户端 time_to_first_token_ms。两者都不叠加到覆盖时长。计时差额无法单独归因。重写日志的时间戳可能不可靠。')],
    [l('Privacy and limits','隐私与限制'),
      l('Files up to 256 MiB are processed in memory. No log is sent or saved. The SVG and summary contain timing patterns and generic tool categories. Review them before sharing. Use the offline download for sensitive work.', '在本页内存中处理不超过 256 MiB 的文件。日志不会上传或保存。SVG 和摘要保留相对时间与通用工具类别，分享前请检查。处理敏感内容时建议使用离线版。')]
  ]
  dialog(l('How Waitscope works','使用 Waitscope'), items.map(([a,b])=>`<h3>${a}</h3><p>${b}</p>`).join('') +
    `<div class="dialog-actions"><button data-do="paste">${l('Paste JSONL','粘贴 JSONL')}</button><button class="primary" data-do="open">${icon('open')}${l('Open log','打开日志')}</button></div>`)
}
function errorNotice(code) {
  const messages = {
    unsupported: ['No supported turns found. Open a Codex rollout or Claude Code .jsonl transcript.', '找不到可识别的轮次。请打开 Codex 或 Claude Code 的 .jsonl 会话文件。'],
    mixed: ['This file mixes Codex and Claude Code records. Open one conversation at a time.', '此文件混用了两种格式。请分开导入每个会话。'],
    multiple: ['Drop a single .jsonl file at a time.', '每次只拖入一个 .jsonl 文件。'],
    tooLarge: ['The file exceeds 256 MiB. Try a smaller transcript.', '文件超过 256 MiB，请换一个更小的会话。'],
    limit: ['This file exceeds the event limit. Try one shorter session.', '文件超过事件数量上限，请使用更短的会话。'],
    unreadable: ['Could not read the file. Try a readable UTF-8 .jsonl file in a recent browser.', '读取失败。请在新版浏览器中打开可读的 UTF-8 .jsonl 文件。']
  }
  const message = messages[code] || messages.limit
  $('notice').hidden = false
  $('notice').innerHTML = `${icon('alert')}<span>${l(...message)}</span><button data-do="dismiss" aria-label="${l('Close','关闭')}">${icon('close')}</button>`
  $('notice').scrollIntoView({block:'nearest'})
}
function stopWorker() {
  worker?.terminate()
  worker = null
}
function readFile(file) {
  if (!file) return
  stopWorker()
  if (file.size > MAX_BYTES) return errorNotice('tooLarge')
  $('notice').hidden = true
  dialog(l('Reading locally','本地读取中'), `<progress max="100" value="0" id="progress"></progress><p>${l('Close to cancel.','关闭此窗口可取消。')}</p>`)
  try {
    const active = worker = readLocalTrace(file, WORKER, data => {
      if (worker !== active) return
      if (data.progress != null) { $('progress').value = data.progress; return }
      stopWorker()
      $('dialog').close()
      if (data.error) return errorNotice(data.error)
      local = data.trace
      use('local')
      $('controls').scrollIntoView({block:'nearest'})
      $('status').textContent = l('Local log ready','本地日志已载入')
    })
  } catch {
    stopWorker()
    $('dialog').close()
    errorNotice('unreadable')
  }
}
function download() {
  const svg = timelineSvg(trace,index,zh,selected,cut)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))
  a.download = 'waitscope-turn-' + number(index) + '.svg'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
async function copy() {
  const value = summary(trace,index,zh,selected,cut)
  try {
    await navigator.clipboard.writeText(value)
    const b = $('copy'), old = b.innerHTML
    if (b.dataset.copied) return
    b.dataset.copied = '1'
    b.innerHTML = icon('check') + l('Copied','已复制')
    $('status').textContent = l('Summary copied','摘要已复制')
    setTimeout(()=>{ b.innerHTML = old; delete b.dataset.copied }, 1800)
  } catch {
    dialog(l('Copy this summary','复制这份摘要'), '<textarea id="manual" readonly aria-labelledby="dialog-title" rows="12"></textarea>')
    $('manual').value = value
    $('manual').select()
  }
}
function paste() {
  dialog(l('Paste one JSONL transcript','粘贴一个 JSONL 会话'),
    `<p>${l('Read locally, one JSON object per line.','仅在本页分析，每行一个 JSON 对象。')}</p>
      <textarea id="text" rows="8" wrap="off" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" aria-labelledby="dialog-title"></textarea>
      <div class="dialog-actions"><button data-do="close">${l('Cancel','取消')}</button><button class="primary" data-do="parse">${l('Analyze locally','本地分析')}</button></div>`)
  $('text').focus()
}
document.addEventListener('click', event => {
  const b = event.target.closest('button')
  if (!b || b.disabled) return
  if (b.dataset.turn != null) {
    $('dialog').close()
    pickTurn(Number(b.dataset.turn))
    document.querySelector('.choose').focus({preventScroll:true})
    return
  }
  if (b.dataset.row != null) {
    selected = Number(b.dataset.row)
    drawRows()
    document.querySelector('[data-row="' + selected + '"]').focus({preventScroll:true})
    return
  }
  switch (b.dataset.do) {
    case 'check-call':
      selected=Number(b.dataset.index)
      cut=50
      rowStart=Math.floor(order().indexOf(selected)/perPage)*perPage
      drawRows()
      document.querySelector('[data-row="'+selected+'"]').focus({preventScroll:true})
      $('detail').scrollIntoView({block:'nearest'})
      break
    case 'overview': overview(); break
    case 'prev': pickTurn(index-1); break
    case 'next': pickTurn(index+1); break
    case 'back': rowStart-=perPage; drawRows(); break
    case 'forward': rowStart+=perPage; drawRows(); break
    case 'order':
      viewRange = viewRange === 'time' ? 'solo' : 'time'
      rowStart = Math.floor(Math.max(0,order().indexOf(selected)) / perPage) * perPage
      render()
      break
    case 'forget': local = null; use(launch); break
    case 'locale': zh=!zh; render(); break
    case 'copy': copy(); break
    case 'save': download(); break
    case 'help': help(); break
    case 'paste': paste(); break
    case 'parse': {
      const data = new Blob([$('text').value])
      $('text').value = ''
      $('dialog').close()
      readFile(data)
      break
    }
    case 'open': $('dialog').close(); $('file').click(); break
    case 'close': stopWorker(); $('dialog').close(); break
    case 'dismiss': $('notice').hidden = true; break
  }
})
$('dialog').addEventListener('close', () => {
  if (!$('dialog').open) { stopWorker(); $('dialog').replaceChildren() }
})
document.addEventListener('change', ({target}) => {
  if (target.id === 'mode') use(target.value)
  if (target.id === 'file') {
    const file = target.files[0]
    target.value = ''
    readFile(file)
  }
})
document.addEventListener('input', ({target}) => {
  if (target.id === 'cut') { cut = Number(target.value); simulate() }
})
document.addEventListener('dragover', e => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  if (!$('dialog').open) $('drop').hidden = false
})
document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true })
document.addEventListener('drop', e => {
  e.preventDefault()
  $('drop').hidden = true
  if ($('dialog').open) return
  const files = e.dataTransfer.files
  if (files.length === 1) readFile(files[0])
  else errorNotice('multiple')
})
use(mode)
