# Reading a Waitscope report

Waitscope measures **recorded intervals**. A tool's result can arrive late, a logger can buffer many events together, or a recorded call can include an approval prompt. Logs like these cannot establish a causal critical path.

Two motivating reports are [Codex #63190](https://github.com/openai/codex/issues/63190) and [Claude Code #55240](https://github.com/anthropics/claude-code/issues/55240). Treat both as individual observations. Waitscope cannot reconstruct approval decisions.

## Inputs

Use one UTF-8 JSONL conversation in file order. Timestamps must be ISO 8601 with seconds and a `Z` or explicit `±HH:MM` offset. Sub-millisecond fractions are truncated. The parser skips unknown records. It counts bad JSON, oversized lines and invalid event times. Mixed recognized formats are rejected.

**Codex rollouts**

- A turn starts at `event_msg.payload.type = task_started` or `turn_started`. A `task_complete`, `turn_complete` or `turn_aborted` ends it. An interrupted or open turn stops at the last observed relevant record. A new start cannot extend the previous turn.
- `response_item` records pair `function_call` or `custom_tool_call` with their output by `call_id` within the same turn. If no primary pair exists, supported native execution, patch or MCP begin/end pairs may stand in. Combining both tracks would risk counting nested tools twice.
- Without a turn start, a prompt or the first relevant record can open a partial segment. A Codex finish without a matching start disables interval analysis. Consecutive user records before any work are treated as a single prompt. Fragments without a finish are provisional.
- When available, `duration_ms` and `time_to_first_token_ms` are independent client readings. A first-token time is shown only if it fits inside the chosen duration. A recognized `Wall time` at the start of a result supplies a separate per-call timer. The parser inspects a bounded header prefix, including Code Mode's text block format, and rounds seconds to the nearest millisecond. See the [Codex tool implementation](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/context.rs) and [Code Mode output](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/code_mode/output.rs).
- A timer exceeding the span by more than 100 ms is flagged. No header changes any interval. A timer may itself be rounded or include overhead. Asynchronous requests are not assumed to block. Generic `exec` calls stay in the Code category without inspecting the commands they wrap.

**Claude Code transcripts**

- A top-level user message starts a turn unless it contains a `tool_result` block. A result-bearing message never acts as a new prompt, even if it contains text. Records marked `isSidechain`, `isMeta` or `isCompactSummary` are skipped.
- An assistant's `message.content[].tool_use` opens a call with `id`. A user `tool_result` with matching `tool_use_id` closes it. Multiple blocks may share the same timestamp and results can arrive out of order.
- A system `turn_duration` record closes the turn. Otherwise, the last recognized event before the next prompt or end of file bounds it. This may omit unrecorded work. Branches, arbitrary SDK traces, nested subagent logs and multi-session concatenations are outside the intended format.

## When the clocks disagree

A mismatch between turn IDs, reversed turn boundaries, a missing Codex start or a Codex `started_at` offset over 2.5 seconds makes placement unreliable. We also withhold the chart when a reported duration differs from the observed span by more than the larger of two seconds and 5% of the report, or when the span is below a tenth of a report of at least 100 ms. These conservative heuristics can catch rewritten history and can also flag legitimate differences between clocks.

Such turns have `timing: "unplaced"` and `stats: null`. Numeric tool timers may remain. Their positions are null. No timestamps are fabricated to make a timeline fit. A missing end, missing ID, reversed pair or out-of-bounds interval contributes no coverage. An ID can open only once per turn. A repeated start invalidates any pending match for that ID. Zero-duration pairs are counted but cannot raise concurrency.

## Accounting

For call `i` use the half-open interval `[startᵢ, endᵢ)`. Sort two edges per nonempty interval. Between successive edge times the set of open calls is constant. A set of size zero means a gap, one assigns solo time to that call, two or more contributes to parallel time. The sweep costs **O(n log n)** time and **O(n)** space. Ending and starting at the same instant creates no overlap.

- `sumMs` adds every span. `coveredMs` is the length of their union.
- `parallelMs` counts each moment with at least two open calls once. `excessMs = sumMs − coveredMs` counts every extra copy.
- `uncoveredMs = observedMs − coveredMs` on usable turns. The longest gap includes leading and trailing gaps.
- `soloMs[i]` is the total length during which only call `i` is open.
- For the slider, remove the last `round(span × percent / 100)` milliseconds of one call. Only its solo segments intersecting the removed suffix can reduce coverage. Each change scans the precomputed segments in linear time. Start times, other calls and the observed turn length stay fixed.

In the [Codex fixture](examples/codex.jsonl), Shell #2 is open from 18s to 82s. Cutting it in half removes [50s, 82s). Other calls cover [50s, 79s). Only [79s, 82s) becomes uncovered. The observed turn still lasts 120s.

## Comparing two turns

The [comparison preview](https://yanyadua.github.io/waitscope/compare/?lang=en) accepts two selected turns. Each file is parsed independently with the rules above. One file selects turns 1 and 2 if both exist. Two files select turn 1 in each, in the order supplied by your browser. Use the selectors and swap button to set A and B. Choose runs of the same task yourself. The program never matches prompts, IDs or tool arguments.

Each row starts at its own zero and uses the same time scale. The signed change is **B − A**, computed in milliseconds before display rounding. The identity below holds whenever both timelines can be placed.

```text
elapsed = coverage + uncovered
        = sum of call spans − double counting + uncovered

Δelapsed = Δsum − Δdouble counting + Δuncovered
```

In the synthetic [A](examples/codex.jsonl) and [B](examples/compare.jsonl) turns, the sums go from 180s to 188s. Double counting goes from 80s to 100s, and gaps from 20s to 14s. So the elapsed change is 8s − 20s − 6s = −18s. **Parallel time** rises only 3s. It cannot replace double counting in the equation because three or more simultaneous calls each add extra copies.

Category rows sum spans, including simultaneous calls. An absent category contributes zero. The displayed counts refer to paired events. The preview shows a dash for an unavailable measurement. It suppresses all differences when timestamps conflict and flags incomplete turns, mixed clients or other data notes. The result describes two observations. To evaluate a change, repeat comparable tasks under similar conditions.

The comparison Markdown includes aggregate durations, counts by generic tool category, source families, turn numbers and quality notes. It includes no call-level timestamps or raw names. Check the report before sharing. The downloadable comparison app contains only the built-in examples. Importing a new pair replaces the previous pair only after both files parse successfully.

## Output and limits

`node bin/waitscope.mjs --demo --json` is an executable example of schema version 1.

| Field | Meaning |
| --- | --- |
| `source`, `version`, `warnings` | Client family, schema version and file-level diagnostic counts |
| `turns[].number`, `state`, `timing` | 1-based turn number, boundary status and placement quality |
| `ms`, `observedMs`, `reportedMs`, `firstTokenMs` | Display duration, event span and optional client clocks in milliseconds. Check `timing` first. An unavailable clock may be null. |
| `calls[]` | Generic `kind`, relative `start` and `end` in milliseconds, optional `wallMs` |
| `stats` | Counts and durations above, peak opens and longest gap length. `soloMs` aligns to the calls array. |
| `turns[].warnings` | Per-turn diagnostic counts. The overview indicates turns that need attention. |

The parser accepts at most 256 MiB per file, 500,000 lines, 60,000 call starts including native fallback events, and 12,000 turns. Lines longer than 16 Mi UTF-16 code units are skipped. IDs are limited to 512 code units. Only durations up to 366 days are accepted. Use a smaller excerpt with full turn boundaries when needed.

For readability the browser paginates at 12 calls. SVG includes up to 10 longest calls, keeping the selected one. Coverage still considers every valid pair. Dense coverage strips snap to a 1,600-column grid. Display labels are rounded. Use JSON for the underlying integer milliseconds.

The page reads one chunk of at most 512 KiB at a time from the file you select. It transfers the buffer to a local worker, which decodes UTF-8 across chunk boundaries and requests the next chunk after consuming the current one. This avoids a WebKit failure when a worker reads a cloned file from an offline page. Cancelling the import terminates the worker and discards the pending read.

The worker returns only approved labels and numeric measurements. A shareable HTML report embeds the selected projection and the built-in examples. The browser cannot remove information from the original file or your system clipboard. Review the resulting timing data before publishing it.
