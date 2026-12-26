// The only data on this page is the first turn in examples/codex.jsonl.
// Each answer is measured independently against the unmodified turn.
const turn = FIRST
const stats = measure(turn)
const choices = [1,5]
const scenarios = choices.map(i => shorten(turn, stats, i, 50))
const best = scenarios[1].freedMs > scenarios[0].freedMs ? 1 : 0
let chosen = -1
const width = value => (100 * value / turn.ms).toFixed(4) + '%'
const rect = (a,b) => `left:${width(a)};width:${width(b-a)}`
const span = i => turn.calls[i].end - turn.calls[i].start
const tool = i => kindName(turn.calls[i].kind, zh) + ' #' + (i + 1)
const option = k => tool(choices[k]) + ' · ' + f(span(choices[k]))

function chart() {
  const current = scenarios[chosen]
  const ticks = Array.from({length:7},(_,i) => `<span>${f(turn.ms*i/6)}</span>`).join('')
  const coverage = stats.segments.filter(s=>s.count).map(s =>
    `<i class="${s.count===1?'single':'parallel'}" style="${rect(s.start,s.end)}"></i>`).join('')
  const gaps = (current?.released ?? []).map(r=>`<i class="gold" style="${rect(r.start,r.end)}"></i>`).join('')
  const rows = turn.calls.map((call,i) => {
    const selected = choices[chosen] === i, k = choices.indexOf(i)
    const tag = k < 0 ? 'div' : 'button'
    const label = tool(i) + ', ' + f(call.start) + ' – ' + f(call.end) + ', ' + f(span(i))
    const attr = k < 0 ? '' : `data-answer="${k}" aria-pressed="${selected}" aria-label="${label}"`
    const tail = selected ? `<i class="cut" style="${rect(current.newEnd,call.end)}"></i>` : ''
    return `<${tag} class="lane trace" ${attr} title="${label}">
      <span class="key">${icon(call.kind,16)}${tool(i)}</span>
      <span class="track"><i style="${rect(call.start,call.end)}"></i>${tail}</span>
      <strong>${f(span(i))}</strong></${tag}>`
  }).join('')
  return `<section class="traces" aria-label="${l('Synthetic Codex timeline','Codex 合成时间轴')}">
    <div class="lane"><span></span><div class="ticks">${ticks}</div></div>
    <div class="lane union"><span class="key">${icon('wave',16)}${l('Covered','调用覆盖')}</span>
      <div class="ribbon">${coverage}${gaps}</div><strong>${f(current?.afterMs ?? stats.coveredMs)}</strong></div>
    ${rows}
    <div class="legend"><span><i class="single"></i>${l('One call','单个调用')}</span>
      <span><i class="parallel"></i>${l('Overlapping calls','多个调用重叠')}</span>
      <span><i class="${current?'gold':'empty'}"></i>${current?l('New gap','新增空档'):l('No calls','无调用')}</span></div>
  </section>`
}

function explain() {
  const verdict = chosen===best ? l('Right. ', '猜对了，') : l('The shorter call wins. ', '再看短的那次，')
  const first = scenarios[0], second = scenarios[1]
  const headline = l(
    'Halving the ' + f(span(choices[best])) + ' call uncovers ' + f(scenarios[best].freedMs) + '.',
    tool(choices[best]) + ' 空出 ' + f(scenarios[best].freedMs) + '。')
  const lines = [
    l(`Other calls still cover ${f(first.maskedMs)} of the ${f(first.cutMs)} cut.`,
      `裁去的 ${f(first.cutMs)} 中，${f(first.maskedMs)} 仍有其他调用。`),
    l(`No other call covers the last ${f(second.cutMs)}.`,
      `最后 ${f(second.cutMs)} 没有其他调用。`)
  ]
  return `<div class="reveal"><h2>${verdict}${headline}</h2>
    ${scenarios.map((s,k)=>`<div class="proof"><b>${tool(choices[k])}</b><span>${lines[k]}</span>
      <strong>${f(stats.coveredMs)} → ${f(s.afterMs)}</strong></div>`).join('')}
    <p>${l('This measures tool coverage. Scheduling and dependencies determine the actual speedup.',
      '这是工具覆盖时间的变化。实际能快多少，还要看调度和依赖关系。')}</p></div>`
}

function drawPuzzle(focus) {
  document.title=l('64s or 16s? A Codex timing puzzle · Waitscope','64 秒还是 16 秒？Codex 耗时小实验 · Waitscope')
  navigation(l('Timing puzzle','耗时小实验'),'',drawPuzzle)
  const title=l('Which call would you cut in half?', '64 秒还是 16 秒？')
  const teaser=l('Six calls add up to 180s but cover 100s of this two-minute turn.',
    '这一轮耗时 120 秒。6 次调用相加有 180 秒，合并重叠区间后覆盖 100 秒。')
  const prompt=l('Keep every start fixed. Which cut leaves a larger gap in tool coverage?',
    '起点不变，只把一条调用从末尾缩短一半。选哪条能空出更多时间？')
  $('view').innerHTML=`<article class="puzzle">
    <div class="eyeline"><span>${icon('play',14)}${l('Synthetic Codex turn','Codex 合成示例')}</span>
      <button id="share">${icon('copy',15)}${l('Copy puzzle link','复制题目链接')}</button></div>
    <h1>${title}</h1><p class="lead">${teaser}</p>
    ${chart()}
    <p class="prompt">${prompt}</p>
    <div class="options">${choices.map((_,k)=>`<button id="answer${k}" data-answer="${k}"
      aria-pressed="${chosen===k}">${icon('shell',18)}${option(k)}</button>`).join('')}</div>
    <div id="answer" role="status"></div>
    <div class="follow">
      <a class="go" href="${appLink()}">${l('Try the full timeline','打开完整时间轴')}${icon('next')}</a>
      <a href="${compareLink()}">${l('Compare two turns','对比两轮会话')}</a>
      ${chosen < 0 ? '' : `<button id="reset">${l('Start over','重新猜一次')}</button>`}
    </div></article>
    <footer><span>${icon('lock',15)}${l('Waitscope reads Codex and Claude Code logs locally. No sign-in.',
      'Waitscope 在本机分析 Codex 和 Claude Code 日志，无需登录。')}</span>${external(feedback,l('Feedback','反馈体验'))}</footer>`
  if (chosen >= 0) {
    $('answer').innerHTML = explain()
    $('reset').onclick = () => { chosen=-1; drawPuzzle(); $('answer0').focus() }
  }
  $('share').onclick = () => copyText(puzzleLink(),l('Copy puzzle link','复制题目链接'))
  for (const b of document.querySelectorAll('[data-answer]')) {
    b.onclick = () => { chosen=Number(b.dataset.answer); drawPuzzle(true) }
  }
  if (focus) {
    $('answer'+chosen).focus({preventScroll:true})
    $('answer').scrollIntoView({block:'nearest'})
  }
}
drawPuzzle()
