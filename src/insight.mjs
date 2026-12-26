// Only localized templates and measured quantities enter a finding.
// A suggested next experiment remains separate from observed evidence.
export function describeFinding(d, zh, f, label) {
  const l=(en,cn)=>zh?cn:en
  const say=(title,why,next,limit='',test='')=>({title,why,next,limit,test})
  const pct=ms=>Number((100*ms/d.totalMs).toFixed(1))+'%'
  const {parts:p,longest,best}=d
  const call=r=>label(r.kind)+' #'+(r.index+1)
  const unknown=l('These events do not separate model work, network delays and unrecorded steps.',
    '事件时间无法区分模型处理、网络等待和未记录的步骤。')
  const fixed=l('Each test halves one call from its end. Start times stay fixed. Real speedups depend on scheduling and dependencies.',
    '每次只从末尾缩短一个调用，所有起点不变。实际提速取决于调度和依赖关系。')
  const compare=()=>{
    if (!best.freedMs) return l(' Halving any single call leaves coverage unchanged.','单独把任何一个调用减半，覆盖都不会减少。')
    return l(` With starts fixed, halving ${call(best)} gives the largest drop in coverage (${f(best.freedMs)}).`,
      `固定起点，逐个模拟减半，${call(best)} 影响最大，覆盖减少 ${f(best.freedMs)}。`)
  }
  switch(d.type) {
    case 'clock': return say(l('Conflicting timestamps need a check','时间记录不一致，先核对时间戳'),
      l('The turn boundaries and events disagree. Individual calls cannot be placed reliably.',
        '轮次边界和事件时间无法对齐。此时无法判断哪些调用重叠。'),
      l('Choose an original log with a full turn instead of a replay.','换一份包含完整起止事件的原始日志，检查是否混入回放记录。'))
    case 'partial': return say(l('This turn has no confirmed finish','这轮没有完整的结束记录'),
      l('The observed end may precede the actual finish. Ranking the gaps would be misleading.',
        '末条记录可能早于实际结束时间。当前只展示已观察到的区间。'),
      l('Finish the run and reload its log, or select a completed turn.','等这轮结束后重新载入，或先选一轮已结束的任务。'))
    case 'quality': return say(l('Check missing or out-of-order events','先核对缺失或乱序的事件'),
      l('Unpaired calls or skipped records can look like gaps. The ranking is withheld.',
        '未配对的调用或跳过的记录可能造成空档，暂不推荐优化目标。'),
      l('Check that the log is complete and contains a single session.','检查文件是否被截断，或合并了多份会话。'))
    case 'instant': return say(l('No measured elapsed time','未测得有效时长'),
      l('The turn starts and ends at the same timestamp.','开始和结束事件的时间戳相同。'),
      l('Try a longer completed turn.','选择一轮持续时间更长的任务。'))
    case 'empty': return say(l('There is no timed tool call to compare','没有可用来排查的工具区间'),
      l('No matched call with a positive duration was recorded.','这一轮没有持续时间大于零的已配对调用。'),
      l('Check whether this task used tools and whether the client logs their results.','确认这轮是否使用了工具，以及客户端是否记录了返回事件。'),unknown)
    case 'gaps': return say(l('Several gaps deserve a closer look','有多段空档值得排查'),
      l(`No call covers ${pct(d.uncoveredMs)} of this turn. The largest gap totals tie at ${f(d.high)}.`,
        `整轮有 ${pct(d.uncoveredMs)} 缺少配对调用。并列最长的空档类别各占 ${f(d.high)}。`),
      l('Repeat the task and compare which gap persists across runs.','重复运行同一任务，查看哪一段空档持续出现。'),unknown)
    case 'before': {
      const first=d.firstTokenMs
      const tt=first==null?'':l(` The first token was reported ${f(first)} after the start.`,`客户端报告的首个词元出现在第 ${f(first)}。`)
      return say(l('Check the delay before the first call','先查第一次调用前的等待'),
        l(`The first tool starts ${f(p.beforeMs)} in, after ${pct(p.beforeMs)} of this turn.`,
          `第一次工具调用前过了 ${f(p.beforeMs)}，占整轮 ${pct(p.beforeMs)}。`)+tt+compare(),
        l('Try the same task and model in a fresh session with only the necessary context. Compare time to the first call.',
          '保持任务和模型相同，在新会话中只带必要上下文，比较首个调用是否更早出现。'),
        first==null?unknown:l('First-token time is already included in this interval. ','首个词元的等待已经包含在这个区间内。')+unknown)
    }
    case 'between': {
      const g=d.focus
      return say(l('Look between tool calls','先查两次调用之间的空档'),
        l(`Time between calls totals ${f(p.betweenMs)} across ${p.gaps} ${p.gaps===1?'gap':'gaps'}. The longest runs from ${f(g.start)} to ${f(g.end)} (${f(g.end-g.start)}).`,
          `调用间有 ${p.gaps} 段空档，合计 ${f(p.betweenMs)}。最长一段从 ${f(g.start)} 到 ${f(g.end)}，持续 ${f(g.end-g.start)}。`)+compare(),
        l('Check what needed the preceding result. Try shortening that result while retaining the necessary information, then compare this gap.',
          '先看下一步依赖前一次结果中的哪些信息。只缩短上一次工具的返回内容，保留必要信息，再比较这段空档。'),unknown)
    }
    case 'after': {
      const a=d.toAnswerMs
      const end=a==null?null:p.afterMs-a
      const recorded=a==null ? '' : l(` The final reply was recorded ${f(a)} after the last result, ${f(end)} before the turn ended.`,
        `从工具返回到记录最终回复用了 ${f(a)}，从该记录到结束用了 ${f(end)}。`)
      const title=l(`Check the ${f(p.afterMs)} after the last tool`,`先查最后一次工具返回后的 ${f(p.afterMs)}`)
      const cleanup=a!=null&&end>a
      const emphasis=a==null||a===end ? '' : cleanup ?
        l(' Most of it follows the final reply record.','主要等待发生在最终回复记录之后。') :
        l(' Most of it precedes the final reply record.','主要等待发生在最终回复记录之前。')
      const why=l(`This gap accounts for ${pct(p.afterMs)} of the turn.`,
        `这段空档占整轮 ${pct(p.afterMs)}。`)+emphasis+recorded+compare()
      const next=cleanup ?
        l('Check the events after the final reply was recorded. Compare the time from that record to completion across runs.',
          '先核对最终回复记录之后的客户端收尾事件。复测从回复记录到结束的间隔。') :
        l('For a repeatable task, hold the model and inputs fixed. Compare the usual reply with a three-line limit over several runs.',
          '在可安全复测的任务上，固定模型和输入，分别按原要求和「只答三行」各跑几次。')
      const test=cleanup ?
        l('If the gap persists after the reply was recorded, investigate client-side completion first.',
          '若多次都慢在回复记录之后，优先核对客户端结束流程。') :
        l('Compare median time after the last tool across runs with similar tool activity. If it barely changes, look beyond reply length.',
          '选工具调用相近的轮次，比较末次返回后时长的中位数。如果变化很小，答复长度就不太可能是主因。')
      return say(title,why,next,(a==null?'':l('The reply marker does not measure streaming time. ','最终回复记录无法反映逐字输出的过程。'))+unknown,test)
    }
    case 'overlap':return say(l('Check the concurrent work together','一起检查重叠的调用'),
      l('Halving any one call leaves its entire removed tail covered by other calls.',
        '逐个把调用缩短一半，裁去的区间都仍有其他调用覆盖。'),
      l('Check which results the next step depends on. Test the whole group if those calls are independent.',
        '查清下一步依赖哪些结果。如果这些调用相互独立，再对整组任务做对照测试。'),fixed)
  }
  const winner=call(best)
  const title=best.kind==='input' ? l(`Check the wait for ${winner}`,`先看${winner} 的等待时间`) :
    l(`Check ${winner} first`,`优先排查${winner}`)
  const why=best.index!==longest.index ?
    l(`Halving ${winner} uncovers ${f(best.freedMs)}. Halving the longest call, ${call(longest)}, uncovers ${f(longest.freedMs)} because ${f(longest.cutMs-longest.freedMs)} still overlaps other calls.`,
      `把${winner} 的跨度减半，覆盖少 ${f(best.freedMs)}。最长的是${call(longest)}，裁去的部分有 ${f(longest.cutMs-longest.freedMs)} 与其他调用重叠，覆盖只少 ${f(longest.freedMs)}。`) :
    l(`${winner} spans ${f(best.spanMs)}. Halving it removes ${f(best.freedMs)} of coverage, equivalent to ${pct(best.freedMs)} of the recorded turn.`,
      `${winner} 的跨度为 ${f(best.spanMs)}。减半后，覆盖会少 ${f(best.freedMs)}，相当于整轮的 ${pct(best.freedMs)}。`)
  const tie=d.ties>1?l(` ${d.ties} calls tie for this result.`,`有 ${d.ties} 次调用并列。`):''
  let next
  switch(best.kind){
    case 'input':next=l('Check whether the question can be answered in the initial request. Keep safety approvals in place.',
      '检查这次询问需要什么信息。试着在开头补齐需求，保留必要的安全审批。');break
    case 'wait':case 'agent':next=l('Check the dependency being awaited. Compare starting independent work earlier without changing its inputs.',
      '检查当时正在等待的任务能否提前启动。保留相同输入，再比较两次用时。');break
    case 'shell':case 'code': {
      const timer=best.wallMs
      if (timer==null) next=l('If safe to reproduce, time this operation in isolation with the same inputs. Compare that timer with the full call span.',
        '若能安全复现，用相同输入单独计时，对比执行时长与完整调用跨度。')
      else if (timer>best.spanMs) next=l(`The reported timer (${f(timer)}) exceeds the span. Check how both clocks were recorded before optimizing.`,
        `工具自报 ${f(timer)}，超出调用跨度。先核对两种计时的起止点。`)
      else if (timer*2<best.spanMs) next=l(`The tool reports ${f(timer)} of ${f(best.spanMs)}. Check what its timer excludes, including any approval or queueing.`,
        `调用跨度为 ${f(best.spanMs)}，工具自报只有 ${f(timer)}。先核对计时范围，再查是否经过了审批或排队。`)
      else next=l(`The tool reports ${f(timer)} of ${f(best.spanMs)}. For a safe repeat, reduce the work in this operation and compare the whole turn.`,
        `调用跨度为 ${f(best.spanMs)}，其中工具自报 ${f(timer)}。若能安全复现，尝试减少这一步的工作量，再比较整轮耗时。`)
      break
    }
    case 'web':case 'mcp':next=l('Compare the service timer with the full call span before trying to reduce the request size.',
      '先对照服务端计时和完整调用跨度，再尝试缩小请求范围。');break
    case 'read':case 'search':next=l('Try a narrower search or read range and compare runs that still return the needed results.',
      '保持目标结果不变，缩小查找或读取范围，再比较两轮覆盖时间。');break
    default:next=l('If safe to reproduce, repeat with the same input and compare the resulting turn, including the time outside calls.',
      '若能安全复现，用相同输入重复运行，对比整轮耗时和调用空档。')
  }
  return say(title,why+tie,next,fixed)
}
