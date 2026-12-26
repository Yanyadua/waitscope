export const kinds = {
  shell: ['Shell', '终端', '#2854d9'], read: ['Read', '读取', '#08857f'],
  search: ['Search', '搜索', '#257889'], web: ['Web', '网络', '#048d81'],
  write: ['Edit', '编辑', '#d6811c'], mcp: ['MCP', 'MCP', '#8460c8'],
  agent: ['Agent', '子代理', '#8057b9'], input: ['Input', '询问', '#b1583c'],
  wait: ['Wait', '等待', '#637894'], code: ['Code', '代码', '#3258d3'],
  plan: ['Plan', '计划', '#986334'], other: ['Other', '其他', '#536678']
}
export const sourceName = source => source === 'codex' ? 'Codex' : 'Claude Code'
export const kindName = (kind, zh) => kinds[kind][zh ? 1 : 0]
export const stateName = (state, zh) => ({
  complete: ['Complete', '已结束'], partial: ['Partial', '边界不全'],
  inferred: ['Last event', '止于末条事件'], open: ['Open', '未结束'],
  aborted: ['Interrupted', '已中断']
})[state][zh ? 1 : 0]

export function time(ms, zh = false) {
  if (ms == null) return '—'
  if (ms > 0 && ms < 1000) return ms + (zh ? '毫秒' : 'ms')
  if (ms >= 600000) {
    const total = Math.round(ms / 1000)
    const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60
    return [h && h + (zh ? '时' : 'h'), m && m + (zh ? '分' : 'm'), s && s + (zh ? '秒' : 's')].filter(Boolean).join(zh ? '' : ' ')
  }
  return Number((ms / 1000).toFixed(ms < 10000 ? 3 : 2)) + (zh ? '秒' : 's')
}

// A CSS node per edge can freeze the page on traces with tens of thousands
// of calls. For very dense traces only, snap positions to a visual pixel grid.
// The measurement and the what-if calculation always use the original segments.
export function bands(segments, ms, columns = 1600) {
  if (segments.length <= columns || !ms) return segments
  const snap = n => Math.round(Math.round(n / ms * columns) * ms / columns)
  const out = []
  for (const s of segments) {
    const start = snap(s.start), end = snap(s.end)
    if (start === end) continue
    const last = out.at(-1)
    if (last && last.end === start && last.count === s.count) last.end = end
    else out.push({ start, end, count: s.count })
  }
  return out
}
export function tick(ms, zh = false) {
  if (ms < 1000) return time(ms, zh)
  if (ms < 60000) return time(Math.round(ms / 100) * 100, zh)
  if (ms < 600000) return time(Math.round(ms / 1000) * 1000, zh)
  const seconds = Math.round(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0')
}

export function headline(t, s, zh) {
  const f = n => time(n, zh)
  if (!s) return zh ? '这轮的时间记录不一致' : 'This turn has conflicting timestamps'
  if (!s.coveredMs) return zh ? '没有可定位的工具耗时' : 'No timed calls in this turn'
  if (!s.excessMs) {
    if (t.calls.filter(c => c.end > c.start).length === 1) {
      return zh ? '一项调用占用 ' + f(s.coveredMs) : 'One call covered ' + f(s.coveredMs)
    }
    return zh ? '调用依次进行，共占 ' + f(s.coveredMs) : 'Calls ran in sequence for ' + f(s.coveredMs)
  }
  return zh ? '调用共计 ' + f(s.sumMs) + '，去重后 ' + f(s.coveredMs) : f(s.sumMs) + ' of calls fit into ' + f(s.coveredMs)
}

export const mark = '<rect width="36" height="36" rx="10" fill="#254dda"/><g fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"><path d="M8 11v9m6.7-4v10m6.6-16v10m6.7-4v10"/></g>'
