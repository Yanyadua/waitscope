import { measure, longestCall, shorten } from './measure.mjs'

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

export function summary(trace, index, zh = false, selected, percent = 50) {
  const t = trace.turns[index], s = measure(t), f = n => time(n, zh)
  const turnNo = trace.number ?? index + 1
  const out = ['**Waitscope · ' + sourceName(trace.source) + ' · ' + (zh ? '第 ' + turnNo + ' 轮' : 'Turn ' + turnNo) + '**',
    headline(t, s, zh), '']
  const row = (en, cn, value) => out.push('- ' + (zh ? cn : en) + ' · **' + value + '**')
  row('Boundary', '轮次状态', stateName(t.state, zh))
  row('Event span', '事件跨度', f(t.observedMs))
  if (t.reportedMs != null) row('Reported duration', '客户端报告时长', f(t.reportedMs))
  if (t.firstTokenMs != null) row('Reported first token', '首个词元时间', f(t.firstTokenMs))
  row('Paired calls', '配对调用数', t.calls.length)
  if (s) {
    row('Call sum', '调用总和', f(s.sumMs))
    row('Covered', '调用覆盖', f(s.coveredMs))
    row('At least two open', '并行时长', f(s.parallelMs))
    row('No paired call', '无配对调用', f(s.uncoveredMs))
    row('Peak open calls', '峰值并行数', s.peak)
    const i = selected ?? longestCall(t)
    if (i >= 0) {
      const c = t.calls[i]
      row(selected == null ? 'Longest call' : 'Selected call', selected == null ? '最长调用' : '所选调用', '#' + (i + 1) + ' ' + kindName(c.kind, zh) + '  ' + f(c.end - c.start))
      row('Only this call open', '仅此调用覆盖', f(s.solo[i]))
      if (c.wallMs != null) row('Reported tool timer', '工具自报时长', f(c.wallMs))
      row('Coverage reduction at ' + percent + '% trim, fixed starts', '起点不变，缩短 ' + percent + '% 后覆盖减少', f(shorten(t, s, i, percent).freedMs))
    }
  }
  if (Object.keys(t.warnings).length || Object.keys(trace.warnings).length) {
    const counts = [...Object.entries(trace.warnings), ...Object.entries(t.warnings)].map(([k, n]) => k + ' × ' + n)
    row('Data notes', '数据提示', counts.join(', '))
  }
  out.push('', zh ? '调用跨度可能含等待。未覆盖的时间无法直接归因。' : 'Call spans can include waiting. Uncovered time has no inferred cause.')
  return out.join('\n') + '\n'
}

export function asJson(trace, index) {
  const turns = trace.turns.flatMap((t, i) => {
    if (index != null && i !== index) return []
    const s = measure(t)
    const stats = s && {
      sumMs: s.sumMs, coveredMs: s.coveredMs, parallelMs: s.parallelMs,
      excessMs: s.excessMs, uncoveredMs: s.uncoveredMs, peak: s.peak,
      soloMs: s.solo, longestGapMs: s.longestGap ? s.longestGap.end - s.longestGap.start : 0
    }
    return [{ number: i + 1, ...t, stats }]
  })
  return JSON.stringify({ ...trace, turns }, null, 2) + '\n'
}

export const mark = '<rect width="36" height="36" rx="10" fill="#254dda"/><g fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"><path d="M8 11v9m6.7-4v10m6.6-16v10m6.7-4v10"/></g>'

// The same SVG is generated by the browser, CLI, and the README build.
// All strings below come from fixed labels or numbers in the projection.
export function timelineSvg(trace, index, zh = false, selected, percent = 50) {
  const t = trace.turns[index], stats = measure(t), f = n => time(n, zh)
  const pick = (en, cn) => zh ? cn : en
  const chosen = selected ?? longestCall(t)
  const focus = stats && chosen >= 0 ? shorten(t, stats, chosen, percent) : null
  const indices = t.calls.map((_, i) => i)
  if (indices.length > 10) {
    indices.sort((a, b) => {
      const weight = i => i === chosen ? Infinity : t.calls[i].end - t.calls[i].start
      return weight(b) - weight(a)
    })
    indices.length = 10
    indices.sort((a, b) => a - b)
  }
  const rows = stats ? indices.length : 0
  const maxId = indices.reduce((max, i) => Math.max(max, i + 1), 0)
  const height = 358 + rows * 42
  const spans = [], ink = '#142c3c', grey = '#50657a', blue = '#254dda'
  const rnd = n => Math.round(n * 100) / 100
  const rect = (x, y, w, h, color, r = 0) => spans.push('<rect x="' + rnd(x) + '" y="' + y + '" width="' + rnd(w) + '" height="' + h + '" rx="' + r + '" fill="' + color + '"/>')
  const txt = (x, y, str, size, weight = 500, color = ink, align = 'start') => {
    spans.push('<text x="' + rnd(x) + '" y="' + y + '" font-size="' + size + '" font-weight="' + weight + '" fill="' + color + '" text-anchor="' + align + '">' + str + '</text>')
  }
  const pos = n => 198 + n * 728 / (t.ms || 1)
  const band = (a, b, y, h, color, r = 0) => {
    if (b > a) rect(pos(a), y, Math.max(0.7, pos(b) - pos(a)), h, color, r)
  }
  rect(0, 0, 1080, height, '#f4f7fc', 18)
  rect(14, 14, 1052, height - 28, '#fff', 13)
  spans.push('<g transform="translate(46 38)">' + mark + '</g>')
  txt(94, 65, 'Waitscope', 26, 750)
  txt(1032, 63, sourceName(trace.source) + '   /   ' + pick('Turn ', '轮次 ') + (trace.number ?? index + 1) + '   /   ' + stateName(t.state, zh), 18, 550, grey, 'end')
  const title = headline(t, stats, zh)
  txt(46, 125, title, title.length > 41 || (zh && title.length > 26) ? 32 : 39, 720)
  const subtitle = stats ? [
    f(t.ms) + pick(' elapsed', ' 总时长'),
    f(stats.parallelMs) + pick(' with overlapping calls', ' 有并行调用'),
    f(stats.uncoveredMs) + pick(' with no paired call', ' 无配对调用')
  ] : [pick('Reported duration  ', '报告时长  ') + f(t.reportedMs), pick('Event span  ', '事件跨度  ') + f(t.observedMs)]
  txt(46, 160, subtitle.join('     /     '), subtitle.join('').length > 74 ? 16 : 19, 500, grey)
  if (stats) {
    for (let i = 0; i <= 4; i++) {
      const n = t.ms * i / 4
      if (!n && i) continue
      rect(pos(n), 209, 1, 36 + rows * 42, '#e1e8f1')
      txt(pos(n), 199, tick(Math.round(n), zh), 15, 500, grey, i === 4 ? 'end' : i === 0 ? 'start' : 'middle')
    }
    txt(46, 235, pick('Coverage', '调用覆盖'), 18, 650)
    rect(198, 217, 728, 18, '#e3eaf2')
    for (const s of bands(stats.segments, t.ms)) {
      if (s.count) band(s.start, s.end, 217, 18, s.count > 1 ? 'url(#overlap)' : '#778fc3')
    }
    for (const r of bands(focus?.released ?? [], t.ms)) band(r.start, r.end, 217, 18, '#ffc468')
    txt(1032, 234, f(stats.coveredMs), f(stats.coveredMs).length > 9 ? 13 : 18, 650, ink, 'end')
    for (const [row, i] of indices.entries()) {
      const c = t.calls[i], y = 274 + row * 42, on = chosen === i
      if (on) rect(34, y - 25, 1012, 38, '#eef3ff', 6)
      txt(46, y, String(i + 1).padStart(2, '0'), 15, 500, grey)
      txt(maxId > 999 ? 109 : 90, y, kindName(c.kind, zh), maxId > 999 ? 15 : 18, on ? 700 : 550, on ? blue : ink)
      band(c.start, c.end, y - 16, 19, kinds[c.kind][2], 4)
      if (on && focus) band(focus.newEnd, c.end, y - 16, 19, 'url(#trim)', 2)
      txt(1032, y, f(c.end - c.start), f(c.end - c.start).length > 9 ? 13 : 18, on ? 700 : 500, on ? blue : ink, 'end')
    }
  } else {
    txt(46, 219, pick('Timeline withheld. Tool positions are unreliable.', '时间戳不可靠，已停用时间轴。'), 21, 600)
  }
  const footer = height - 80
  if (focus) {
    const name = kindName(t.calls[chosen].kind, zh) + ' #' + (chosen + 1)
    const conclusion = zh ? name + ' 缩短 ' + percent + '%，调用覆盖减少 ' + f(focus.freedMs) :
      'Shorten ' + name + ' by ' + percent + '%   /   ' + f(focus.freedMs) + ' less coverage'
    txt(46, footer, conclusion, 22, 700, blue)
  } else {
    txt(46, footer, pick('No timed call to shorten.', '没有可模拟的计时调用。'), 19, 600, grey)
  }
  const flag = (rows < t.calls.length && stats ? pick('Selected rows only. ', '仅显示部分调用。') : '')
    + (Object.keys(t.warnings).length || Object.keys(trace.warnings).length ? pick('Data notes present. ', '存在数据提示。') : '')
  const note = focus ? pick('Fixed starts. Actual time saved is unknown.', '起点不变。无法据此预测实际提速。') : pick('Only observed timings are included.', '仅包含可观测的计时。')
  txt(46, footer + 35, flag + note, flag.length > 25 ? 14 : 16, 500, grey)
  txt(1032, footer + 35, 'yanyadua.github.io/waitscope', 16, 550, grey, 'end')
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="' + height + '" viewBox="0 0 1080 ' + height + '" role="img" aria-labelledby="title">' +
    '<title id="title">Waitscope · ' + title + '</title><defs>' +
    '<pattern id="overlap" patternUnits="userSpaceOnUse" width="8" height="8"><rect width="8" height="8" fill="#233f7a"/><path d="M-2 2l4-4M0 8l8-8M6 10l4-4" stroke="#6886bc" stroke-width="2"/></pattern>' +
    '<pattern id="trim" patternUnits="userSpaceOnUse" width="8" height="8"><rect width="8" height="8" fill="#fff" fill-opacity=".74"/><path d="M-2 2l4-4M0 8l8-8M6 10l4-4" stroke="#fff" stroke-width="2"/></pattern>' +
    '</defs><g font-family="Avenir Next,system-ui,Segoe UI,Arial,sans-serif" style="font-variant-numeric:tabular-nums">' +
    spans.join('\n') + '</g></svg>\n'
}
