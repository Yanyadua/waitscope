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

## Choosing what to check

The [decision rules](src/diagnose.mjs) use only projected timing data and generic tool categories. [English and Chinese text](src/insight.mjs) is generated locally with fixed templates. A finding is a proposed investigation. A single run cannot establish what caused a delay.

For a complete turn with positive paired spans, split the observation into four disjoint parts. Ignore zero-length pairs for the split.

```text
elapsed = before the first call + covered by at least one call
        + uncovered between calls + after the last result
```

1. When gaps together exceed coverage, compare the three gap totals. For a leading gap, show the reported time to first token if it falls inside that gap. For internal gaps, sum them and highlight the longest individual one. Tied totals leave the choice open.
2. For a trailing gap, an explicit Codex `final_answer` marker on an assistant message may split it further. Use the earliest such record only if it falls after or at the end of all paired calls and within a completed turn with consistent clocks. A streamed reply may already be visible by then. If more time follows the record than precedes it, check the completion events first. Otherwise try varying the requested reply length. The suggestion is a testable hypothesis even when the marker is absent.
3. When coverage is at least half of elapsed time, simulate a 50% trim of each call independently. Rank by the exact decrease in coverage. Give the longest call preference when it ties for first and report the tie. If no single cut changes coverage, check the overlapping group. Each solo segment belongs to exactly one call. Scoring every candidate takes one pass over the segments after the boundary sort.
4. For a selected shell or code call, check any separate tool timer. When it accounts for less than half the span, the suggestion starts with the timer's scope. A longer timer calls for checking the clocks. For an input wait, keep approval steps intact.

The half-duration and majority thresholds are simple priorities for a first check. They do not model scheduling or assign a probability to a cause. The manual slider is a separate scenario and never changes the original evidence.

For the [late-gap example](examples/after.jsonl), the four parts are 4s + 10s + 6s + 40s. The final reply record is 38s into the 40s gap. Even if the longest call were halved, coverage would change by just 3s. A useful follow-up holds the task and model fixed, varies only requested answer length and compares the median trailing gap across several runs with similar tool activity.

An unplaced clock, an unfinished turn, missing or disordered pairs, or skipped invalid input records suppress the priority ranking. Without positive spans the first and last call boundaries are undefined. The app can still show available measurements.

## Comparing two turns

The [comparison page](https://yanyadua.github.io/waitscope/compare/?lang=en) accepts two selected turns. Each file is parsed independently with the rules above. One file selects turns 1 and 2 if both exist. Two files select turn 1 in each, in the order supplied by your browser. Use the selectors and swap button to set A and B. Choose runs of the same task yourself. The program never matches prompts, IDs or tool arguments.

Each row starts at its own zero and uses the same time scale. The signed change is **B − A**, computed in milliseconds before display rounding. The identity below holds whenever both timelines can be placed.

```text
elapsed = coverage + uncovered
        = sum of call spans − double counting + uncovered

Δelapsed = Δsum − Δdouble counting + Δuncovered
```

In the synthetic [A](examples/codex.jsonl) and [B](examples/compare.jsonl) turns, the sums go from 180s to 188s. Double counting goes from 80s to 100s, and gaps from 20s to 14s. So the elapsed change is 8s − 20s − 6s = −18s. **Parallel time** rises only 3s. It cannot replace double counting in the equation because three or more simultaneous calls each add extra copies.

The same change can be traced to the four disjoint parts. The time to the first call is unchanged, coverage falls 12s, internal gaps shrink 8s and the trailing gap grows 2s. The explanation starts with the largest change in the direction of the total and shows what offset it. When the total stays flat, it checks for movements that cancel out. This explanation requires two distinct, complete turns from the same client, positive coverage on both sides and no data warnings.

Category rows sum spans, including simultaneous calls. An absent category contributes zero. The displayed counts refer to paired events. The comparison shows a dash for an unavailable measurement. It suppresses all differences when timestamps conflict and flags incomplete turns, mixed clients or other data notes. The result describes two observations. To evaluate a change, repeat comparable tasks under similar conditions.

The comparison Markdown includes aggregate durations, counts by generic tool category, source families, turn numbers and quality notes. It includes no call-level timestamps or raw names. Check the report before sharing. The downloadable comparison app contains only the built-in examples. Importing a new pair replaces the previous pair only after both files parse successfully.

## Comparing repeated runs

The [repeated runs view](https://yanyadua.github.io/waitscope/compare/?repeat=1&lang=en) compares groups chosen by the user. Choose runs with the same task and model. With one file, use disjoint groups like `1,3,5` and `2,4,6`. With two files, A and B each use the turn numbers in the corresponding file. An inclusive range like `1-4` selects four turns. Avoid selecting copies of the same observations from different files. Waitscope does not identify sessions across files.

Each group needs at least two turns. For useful experiments, repeat each condition several times in alternating order. A warning, unfinished observation, missing timeline or absent positive coverage prevents calculation for the entire selection. No run is silently removed. The comparison checks generic tool categories and counts. Those cannot verify task, model, parameters, or whether a change was the only difference.

For each measure, sort the values in each group and take the middle value, averaging the middle two for an even count. Report the difference between the medians of B and A. The range covers the smallest to largest **observed** values. It is not a confidence interval. If the ranges overlap, count how many B observations are strictly below the median of A. If they separate, compare the nearest two ends. The observations cannot establish causation or predict future runs. The median of a sum can differ from the sum of the medians, so the four median differences need not reconcile to the median change in total time.

The [synthetic repeated-run log](examples/repeat.jsonl) contains six independent observations. Its A and B groups have trailing gaps of 38–42s and 14–18s, with medians of 40s and 16s. The tool coverage median is 10s in both. Copying or saving this view includes the aggregate findings and medians, without the entered selections.

## Output and limits

`node bin/waitscope.mjs --demo --json` is an executable example of schema version 1.

| Field | Meaning |
| --- | --- |
| `source`, `version`, `warnings` | Client family, schema version and file-level diagnostic counts |
| `turns[].number`, `state`, `timing` | 1-based turn number, boundary status and placement quality |
| `ms`, `observedMs`, `reportedMs`, `firstTokenMs` | Display duration, event span and optional client clocks in milliseconds. Check `timing` first. An unavailable clock may be null. |
| `calls[]` | Generic `kind`, relative `start` and `end` in milliseconds, optional `wallMs` |
| `stats` | Counts and durations above, peak opens and longest gap length. `soloMs` aligns to the calls array. |
| `finalAnswerMs` | Optional time of an explicit final reply record relative to the start of the turn. |
| `analysis.focus` | Priority (`before`, `between`, `after`, `gaps`, `tool` or `overlap`), or why ranking was withheld (`clock`, `partial`, `quality`, `empty` or `instant`). |
| `analysis.beforeMs`, `betweenMs`, `afterMs` | Uncovered durations when a four-part comparison is possible. Add `stats.coveredMs` to recover elapsed time. |
| `analysis.callNumber`, `halfTrimReductionMs` | For a tool recommendation, the 1-based call number and the change in coverage in the fixed-start scenario. |
| `analysis.lastResultToFinalMs` | For a trailing-gap finding with an explicit reply marker, the delay from last result to that marker. |
| `turns[].warnings` | Per-turn diagnostic counts. The overview indicates turns that need attention. |

The parser accepts at most 256 MiB per file, 500,000 lines, 60,000 call starts including native fallback events, and 12,000 turns. Lines longer than 16 Mi UTF-16 code units are skipped. IDs are limited to 512 code units. Only durations up to 366 days are accepted. Use a smaller excerpt with full turn boundaries when needed.

For readability the browser paginates at 12 calls. SVG includes up to 10 longest calls, keeping the selected one. Coverage still considers every valid pair. Dense coverage strips snap to a 1,600-column grid. Display labels are rounded. Use JSON for the underlying integer milliseconds.

The page reads one chunk of at most 512 KiB at a time from the file you select. It transfers the buffer to a local worker, which decodes UTF-8 across chunk boundaries and requests the next chunk after consuming the current one. This avoids a WebKit failure when a worker reads a cloned file from an offline page. Cancelling the import terminates the worker and discards the pending read.

The worker returns only approved labels and numeric measurements. A shareable HTML report embeds the selected projection and the built-in examples. The browser cannot remove information from the original file or your system clipboard. Review the resulting timing data before publishing it.
