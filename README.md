# Waitscope

Find where to look first when a **Codex** or **Claude Code** turn feels slow. Waitscope shows the timing evidence, suggests one change to test, and lets you check the numbers on a timeline. It runs locally in a browser or with Node.js.

**[Try the demo](https://yanyadua.github.io/waitscope/?lang=en)** · [Download offline HTML](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.html) · [Download CLI](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.mjs) · [简体中文](README.zh-CN.md)

**[64s or 16s? Try the timing puzzle](https://yanyadua.github.io/waitscope/try/)** · [Compare two turns](https://yanyadua.github.io/waitscope/compare/?lang=en) · [Compare repeated runs](https://yanyadua.github.io/waitscope/compare/?repeat=1&lang=en)

In this two-minute example, six calls add up to 180 seconds. They cover only 100 seconds on the clock. If you could halve one call, which would change coverage more?

[![A synthetic 120-second Codex turn. Halving Shell 6 removes eight seconds of coverage, more than halving any other call.](assets/example.svg)](https://yanyadua.github.io/waitscope/?lang=en)

Try two clicks in the [synthetic example](examples/codex.jsonl). Leave the slider at 50%.

| Select | Original span | Remove from the end | Still covered by other calls | Drop in coverage |
| --- | ---: | ---: | ---: | ---: |
| Shell #2 | 64s | 32s | 29s | **3s** |
| Shell #6 | 16s | 8s | 0s | **8s** |

The shorter call exposes more time. Waitscope keeps every start fixed, so this comparison tells you where to investigate. Real speedups also depend on scheduling and dependencies.

## What if the tools already finished?

[Open a different synthetic turn](https://yanyadua.github.io/waitscope/?example=after&lang=en). The last tool returns at 20s in a 60s turn. Halving the longest call changes coverage by just 3s. **The 40s after the last result is the first place to look.**

The log records a final reply 38s after the last result, then the turn ends 2s later. Most of the gap precedes the reply record. This timestamp cannot distinguish generation, streaming, transport or unrecorded steps.

For a repeatable task, keep the model and input fixed. Request the usual answer in one set of runs and just three lines in another. Compare median time after the last result in runs with similar tool activity. If it barely moves, investigate other explanations. The report uses [local timing rules](METHOD.md#choosing-what-to-check) and omits rankings when events are missing or timestamps conflict.

## Did a change make the next run faster?

[Compare two turns in your browser](https://yanyadua.github.io/waitscope/compare/?lang=en). In the synthetic example, call spans add up to **8s more** in run B, yet the turn ends **18s earlier**. Tool coverage dropped by 12s and gaps between calls shrank by 8s. An extra 2s after the last result offset part of that improvement.

Open one JSONL file and pick two turns, or select two files together. Choose runs of the same task. Both timelines start at zero and use the same scale. **B − A** is the observed change. The comparison withholds differences for conflicting timestamps and flags incomplete turns. [Download the offline comparison app](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope-compare.html) to use both comparison modes without a network connection.

**Does it hold across runs?** [Try six synthetic observations](https://yanyadua.github.io/waitscope/compare/?repeat=1&lang=en). Group A uses turns `1,3,5` and B uses `2,4,6` from [one log](examples/repeat.jsonl). The median wait after the last tool drops from 40s to 16s. The longest wait in B (18s) is shorter than the shortest in A (38s). Switch to tool coverage and both groups have a median of 10s. Use the selector to investigate other measures.

[What would you investigate next?](https://github.com/Yanyadua/waitscope/issues/new?template=feedback.yml) One sentence is enough. Please keep your logs private.

## Open a log

1. Open the [web app](https://yanyadua.github.io/waitscope/) or download [waitscope.html](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.html) and open it directly. Both work without an account or API key.
2. Drop one UTF-8 `.jsonl` file. Common locations are `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` and `~/.claude/projects/<project>/*.jsonl`.
3. Open **Why this recommendation?** to see the four parts of elapsed time. Teal marks a gap to check. Select a call and move the slider to see which parts of its tail would become uncovered in gold.
4. **Save SVG** or **Copy summary** to discuss the timing without posting the transcript.

No file handy? Try [parallel Claude Code calls](https://yanyadua.github.io/waitscope/?example=claude&lang=en) or [download the synthetic input](examples/claude.jsonl). The third Codex example demonstrates a clock conflict. To reproduce the comparison, open [codex.jsonl](examples/codex.jsonl) and [compare.jsonl](examples/compare.jsonl) together. Select the first turn in each and put the 120s turn on side A.

## From a terminal

Download [waitscope.mjs](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.mjs). It runs on Node.js 20+ with no package installation.

```sh
node waitscope.mjs --demo
node waitscope.mjs session.jsonl --list
node waitscope.mjs session.jsonl --turn 2 --html > turn.html
node waitscope.mjs session.jsonl --turn 2 --svg > turn.svg
node waitscope.mjs --json - < session.jsonl
```

Default output is Markdown for the longest turn with a positive paired span, falling back to a turn with usable timestamps. `--json` includes all turns unless you pass `--turn N`. The interactive `--html` report includes just the selected turn and the built-in examples. Add `--zh` for Chinese labels. The tool reads only the file or stdin you specify.

## What the timeline measures

| Measurement | Meaning |
| --- | --- |
| Span | Time from a recorded call to its matching result. This can include queues and approval waits. |
| Coverage | Time with at least one paired call open. A sweep over interval boundaries counts each millisecond once. |
| Parallel | Time with at least two calls open. Triple overlap counts once here and twice in the difference between sum and coverage. |
| Solo | Time covered only by the selected call. The slider removes a suffix and recomputes the effect on coverage. |
| Gap | Time without a paired call. The log alone cannot distinguish model work, user input, network delays or missing events. |

Codex sometimes supplies an independent `Wall time` header. Waitscope shows it alongside the span. A difference cannot identify approval time. When turn clocks disagree materially, Waitscope withholds the timeline and keeps the reported duration. Incomplete pairs never receive invented endpoints.

See [formats, assumptions and limits](METHOD.md) for supported records, fallback behavior and the JSON schema.

## Privacy

- The web app processes files in a local worker. No analytics, network requests from the parser, browser storage or external dependencies. Its content security policy blocks network connections. Visiting the hosted page still requests the page from GitHub.
- Exports contain relative times, generic tool categories and data-quality notes. Raw names, arguments, chat text, outputs, IDs, filenames and calendar timestamps stay out. **Timing patterns can still be identifying.** Review a report before sharing it.
- For sensitive sessions, use the downloaded HTML offline or the CLI. Never attach a real transcript to an issue.

## Develop

```sh
git clone https://github.com/Yanyadua/waitscope.git
cd waitscope
node bin/waitscope.mjs --demo
npm run check
npm run dist
```

`npm run build` regenerates the web app, puzzle, comparison and README diagram. `npm run check` checks the output and runs tests, including 1,000 random interval sets and 500 pairs of turns. `npm run dist` also writes the single-turn HTML, comparison HTML, CLI and SHA-256 checksums to `dist/`. No install step.

Contributions that improve format support are welcome. Please include a tiny **synthetic** fixture and an expected measurement. [MIT](LICENSE) · Independent project by [Yanyadua](https://github.com/Yanyadua).
