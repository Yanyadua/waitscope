// The only module that sees transcript records. The output is a closed set of
// tags, booleans, counts and relative durations. Never propagate a parse error,
// an absolute time, a call ID, a filename or text from an input record.
export const limits = Object.freeze({
  bytes: 256 * 1024 * 1024, lineChars: 16 * 1024 * 1024,
  records: 500_000, calls: 60_000, turns: 12_000, idChars: 512
})
const maxDuration = 366 * 86_400_000
const duration = n => Number.isSafeInteger(n) && n >= 0 && n <= maxDuration ? n : null
const validId = s => typeof s === 'string' && s.length > 0 && s.length <= limits.idChars
const count = (bag, code, n = 1) => { bag[code] = (bag[code] || 0) + n }

function instant(value) {
  // Require an explicit UTC offset. Never guess the viewer's time zone.
  if (typeof value !== 'string' || value.length > 48) return null
  const parts = /^(\d{4})-(\d{2})-(\d{2})T\d\d:\d\d:\d\d(?:\.[0-9]+)?(?:Z|[+-]\d\d:\d\d)$/.exec(value)
  if (!parts || +parts[3] < 1 || +parts[3] > new Date(Date.UTC(+parts[1], +parts[2], 0)).getUTCDate()) return null
  const n = Date.parse(value)
  return Number.isFinite(n) ? n : null
}

// Only stable, generic display names cross the projection boundary. In
// particular, a private MCP server or tool name must not reach the report.
const tools = new Map([
  ['shell', 'bash shell exec_command shell_command powershell terminal execute_command'],
  ['read', 'read read_file list_directory ls view_image view'],
  ['search', 'grep glob grep_files search search_files toolsearch'],
  ['write', 'edit multiedit write apply_patch notebookedit write_file'],
  ['web', 'webfetch websearch web_search web_search_call fetch search_query'],
  ['agent', 'task agent spawn_agent send_input close_agent resume_agent'],
  ['input', 'askuserquestion request_user_input request_user_input_async request_permissions'],
  ['wait', 'wait wait_agent wait_for_agent write_stdin taskoutput'],
  ['code', 'exec code_mode'],
  ['plan', 'update_plan todowrite exitplanmode enterplanmode']
].flatMap(([kind, names]) => names.split(' ').map(name => [name, kind])))

function category(raw) {
  if (typeof raw !== 'string' || raw.length > 512) return 'other'
  const name = raw.toLowerCase().replace(/^(functions|collaboration)\./, '')
  return name.startsWith('mcp__') ? 'mcp' : tools.get(name) || 'other'
}

// Codex sometimes emits a separate stopwatch in the tool's response header.
// It does not establish a start time. Inspect a bounded, anchored prefix only.
// Never interpret arbitrary tool body text or use a header to move an event.
function headerMs(output) {
  const value = Array.isArray(output) && output[0]?.type === 'input_text' ? output[0].text : output
  if (typeof value !== 'string') return null
  const prefix = value.slice(0, 384).replace(/\r\n/g, '\n')
  const standard = /^(?:(?:Chunk ID: [a-zA-Z0-9_-]+|Exit code: -?\d+)\n)?Wall time: (\d+(?:\.\d+)?) seconds\n(?=Output:|Process (?:exited|running)|Original token count:|Total output lines:|aborted by user)/
  const code = /^Script (?:completed|running with cell ID [\w:.-]+|failed)\nWall time (\d+(?:\.\d+)?) seconds(?: \(code-mode [\d.]+ seconds; overhead -?[\d.]+ seconds\))?\nOutput:/
  const match = standard.exec(prefix) || code.exec(prefix)
  return match ? duration(Math.round(Number(match[1]) * 1000)) : null
}

const begins = new Set(['task_started', 'turn_started'])
const endings = new Set(['task_complete', 'turn_complete', 'turn_aborted'])
const invocations = new Set(['function_call', 'custom_tool_call'])
const responses = new Set(['function_call_output', 'custom_tool_call_output'])
const nativeTools = new Map([
  ['exec_command_begin', 'shell'], ['patch_apply_begin', 'write'], ['mcp_tool_call_begin', 'mcp']
])
const nativeEnds = new Set(['exec_command_end', 'patch_apply_end', 'mcp_tool_call_end'])
const newTrack = () => ({ pending: new Map(), seen: new Set(), pairs: [], warnings: {} })

export function createReader() {
  let source = null, turn = null, records = 0, started = 0
  const warnings = {}, turns = []
  function select(name) {
    if (source && source !== name) throw new Error('mixed')
    source = name
  }
  function begin(t, explicit = false, payload = {}) {
    if (turn) finish(turn.last, turn.explicit ? 'partial' : 'inferred')
    if (turns.length >= limits.turns) throw new Error('tooManyTurns')
    turn = {
      start: t, last: t, explicit, id: validId(payload.turn_id) ? payload.turn_id : null,
      reportedStart: payload.started_at, main: newTrack(), native: newTrack(), warnings: {}
    }
  }
  function observe(t) {
    if (!turn) begin(t)
    if (t < turn.last) count(turn.warnings, 'outOfOrder')
    turn.last = Math.max(turn.last, t)
  }
  function pair(track, id, t, kind = null, wallMs = null) {
    if (!validId(id)) return count(track.warnings, 'missingId')
    if (kind !== null) {
      if (++started > limits.calls) throw new Error('tooManyCalls')
      if (track.seen.has(id)) {
        // An ambiguous ID must not be paired with an arbitrary end.
        track.pending.delete(id)
        count(track.warnings, 'duplicate')
        return
      }
      track.seen.add(id)
      track.pending.set(id, { start: t, kind })
      return
    }
    const open = track.pending.get(id)
    if (!open) return count(track.warnings, 'orphan')
    track.pending.delete(id)
    if (open.start > t) return count(track.warnings, 'reversed')
    track.pairs.push({ ...open, end: t, wallMs })
  }
  function finish(t, state, payload = {}) {
    if (!turn) {
      if (duration(payload.duration_ms) === null) return count(warnings, 'missingStart')
      begin(t)
    }
    const { start, id, explicit, main, native, warnings: notes } = turn
    const observedMs = duration(t - start)
    const reportedMs = duration(payload.duration_ms)
    const reportedStart = turn.reportedStart ?? payload.started_at
    const badId = id && validId(payload.turn_id) && payload.turn_id !== id
    const drift = Number.isInteger(reportedStart) && Math.abs(start - reportedStart * 1000) > 2500
    const mismatch = reportedMs !== null && (
      Math.abs(t - start - reportedMs) > Math.max(2000, reportedMs * 0.05) ||
      (reportedMs >= 100 && t - start < reportedMs / 10)
    )
    // Replayed Codex history can have many minutes compressed into a few
    // milliseconds. Keep its reported total, never invent interval positions.
    const missingStart = source === 'codex' && !explicit && endings.has(payload.type)
    if (badId) count(notes, 'turnId')
    if (drift || mismatch || observedMs === null) count(notes, 'clock')
    if (missingStart) count(notes, 'missingStart')
    const conflict = !!(badId || drift || mismatch || observedMs === null || missingStart)
    const ms = conflict ? (reportedMs ?? observedMs ?? 0) : observedMs
    const first = duration(payload.time_to_first_token_ms)
    const firstTokenMs = first !== null && first <= ms ? first : null
    // Native execution events can be nested inside response items. Never
    // combine the two tracks. Use the fallback only if no primary pair exists.
    const track = main.pairs.length || !native.pairs.length ? main : native
    for (const [key, n] of Object.entries(track.warnings)) count(notes, key, n)
    if (track.pending.size) count(notes, 'pending', track.pending.size)
    if (track === native) count(notes, 'fallback')
    const calls = []
    for (const pair of track.pairs) {
      const { kind, wallMs } = pair
      if (conflict) {
        calls.push({ kind, start: null, end: null, wallMs })
        continue
      }
      if (pair.start < start || pair.end > t) {
        count(notes, 'outside')
        continue
      }
      if (pair.end === pair.start) count(notes, 'instant')
      if (wallMs !== null && wallMs > pair.end - pair.start + 100) count(notes, 'timerLonger')
      calls.push({ kind, start: pair.start - start, end: pair.end - start, wallMs })
    }
    if (!conflict) calls.sort((a, b) => a.start - b.start || b.end - a.end)
    // An explicit final-answer event is a timestamp, not a measurement of
    // model work or the moment at which a user first saw streamed output.
    const finalMs = duration(turn.finalAt - start)
    const useFinal = !conflict && state === 'complete' && finalMs !== null &&
      finalMs <= ms && calls.every(c => c.end <= finalMs)
    turns.push({
      ms, observedMs, reportedMs, firstTokenMs, state, timing: conflict ? 'unplaced' : 'events',
      ...(useFinal ? {finalAnswerMs:finalMs} : {}),
      warnings: notes, calls
    })
    turn = null
  }
  function codex(e) {
    const p = e.payload
    const k = p?.type
    const isEvent = e.type === 'event_msg'
    const relevant = isEvent
      ? begins.has(k) || endings.has(k) || nativeTools.has(k) || nativeEnds.has(k)
        || k === 'user_message' || k === 'agent_message'
      : invocations.has(k) || responses.has(k) || k === 'message'
    if (!relevant) return
    select('codex')
    const t = instant(e.timestamp)
    if (t === null) return count(warnings, 'timestamp')
    if (isEvent && begins.has(k)) return begin(t, true, p)
    if (isEvent && endings.has(k)) return finish(t, k === 'turn_aborted' ? 'aborted' : 'complete', p)
    // A user message can occur in both tracks. Do not split an explicit
    // turn, or turn the duplicate prompt in an older rollout into a new turn.
    const prompt = k === 'user_message' || (k === 'message' && p.role === 'user')
    if (prompt && !turn?.explicit && (!turn || turn.progress)) return begin(t)
    // Do not open a turn for the preamble in a rollout.
    if (!turn && k === 'message' && p.role !== 'assistant' && p.role !== 'user') return
    observe(t)
    if (!prompt) turn.progress = true
    if (p.phase === 'final_answer' &&
      ((isEvent && k === 'agent_message') || (!isEvent && k === 'message' && p.role === 'assistant'))) {
      turn.finalAt = Math.min(turn.finalAt ?? t, t)
    }
    if (invocations.has(k)) pair(turn.main, p.call_id, t, category(p.name))
    if (responses.has(k)) pair(turn.main, p.call_id, t, null, headerMs(p.output))
    if (nativeTools.has(k)) pair(turn.native, p.call_id, t, nativeTools.get(k))
    if (nativeEnds.has(k)) pair(turn.native, p.call_id, t)
  }
  function claude(e) {
    if (e.isSidechain === true || e.isMeta === true || e.isCompactSummary === true) return
    const end = e.type === 'system' && e.subtype === 'turn_duration'
    if (!end && (!e.message || (e.type !== 'user' && e.type !== 'assistant'))) return
    const content = e.message?.content
    if (!end && !Array.isArray(content) && typeof content !== 'string') return
    select('claude')
    const t = instant(e.timestamp)
    if (t === null) return count(warnings, 'timestamp')
    if (end) {
      if (turn) finish(t, 'complete', { duration_ms: e.durationMs })
      return
    }
    const parts = Array.isArray(content) ? content : []
    const result = parts.some(p => p?.type === 'tool_result')
    if (e.type === 'user' && !result) return begin(t, true)
    observe(t)
    for (const part of parts) {
      if (part?.type === 'tool_use' && e.type === 'assistant') {
        pair(turn.main, part.id, t, category(part.name))
      } else if (part?.type === 'tool_result' && e.type === 'user') {
        pair(turn.main, part.tool_use_id, t)
      }
    }
  }
  function line(s) {
    if (++records > limits.records) throw new Error('tooManyRecords')
    if (s === null || s.length > limits.lineChars) return count(warnings, 'longLine')
    if (!s.trim()) return
    let e
    try { e = JSON.parse(s) } catch { return count(warnings, 'invalidJson') }
    if (!e || typeof e !== 'object') return count(warnings, 'invalidJson')
    if (e.type === 'event_msg' || e.type === 'response_item') codex(e)
    else claude(e)
  }
  function done() {
    if (turn) finish(turn.last, turn.explicit && source === 'codex' ? 'open' : 'inferred')
    if (!turns.length) throw new Error('unsupported')
    return { version: 1, source, warnings, turns }
  }
  return { line, done }
}

// Shared, bounded line reader for File streams in the browser and files/stdin
// in Node. A giant base64 attachment cannot grow carry without limit.
export async function readTrace(chunks) {
  const reader = createReader()
  const decoder = new TextDecoder()
  let bytes = 0, carry = '', over = false
  function append(s) {
    let start = 0
    while (start < s.length) {
      const end = s.indexOf('\n', start)
      const until = end < 0 ? s.length : end
      if (!over) {
        if (carry.length + until - start > limits.lineChars) {
          over = true
          carry = ''
        } else carry += s.slice(start, until)
      }
      if (end < 0) break
      reader.line(over ? null : carry)
      start = end + 1
      carry = ''
      over = false
    }
  }
  for await (const bytesIn of chunks) {
    bytes += bytesIn.byteLength
    if (bytes > limits.bytes) throw new Error('tooLarge')
    append(decoder.decode(bytesIn, { stream: true }))
  }
  append(decoder.decode())
  if (carry || over) reader.line(over ? null : carry)
  return reader.done()
}

export const parseTrace = text => readTrace([new TextEncoder().encode(text)])
