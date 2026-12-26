# Waitscope

See which tool calls overlapped in a **Codex** or **Claude Code** turn. Open one JSONL log in your browser, or run a single Node script offline.

**[Try the demo](https://yanyadua.github.io/waitscope/?lang=en)** · [Download offline HTML](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.html) · [Download CLI](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.mjs) · [简体中文](README.zh-CN.md)

**[64s or 16s? Try the timing puzzle](https://yanyadua.github.io/waitscope/try/)** · [Compare two turns (preview)](https://yanyadua.github.io/waitscope/compare/?lang=en)

In this two-minute example, six calls add up to 180 seconds. They cover only 100 seconds on the clock. If you could halve one call, which would change coverage more?

[![A 120-second Codex turn. The last 32 seconds of Shell 2 overlap other calls for 29 seconds. Only the final 3 seconds are uncovered by the cut.](assets/example.svg)](https://yanyadua.github.io/waitscope/?lang=en)

Try two clicks in the [synthetic example](examples/codex.jsonl). Leave the slider at 50%.

| Select | Original span | Remove from the end | Still covered by other calls | Drop in coverage |
| --- | ---: | ---: | ---: | ---: |
| Shell #2 | 64s | 32s | 29s | **3s** |
| Shell #6 | 16s | 8s | 0s | **8s** |

The shorter call exposes more time. Waitscope keeps every start fixed, so this comparison tells you where to investigate. Real speedups also depend on scheduling and dependencies.

## Did a change make the next run faster?

[Compare two turns in your browser](https://yanyadua.github.io/waitscope/compare/?lang=en). In the synthetic example, call spans add up to **8s more** in run B, yet the turn ends **18s earlier**. After merging overlaps, coverage drops by 12s and gaps shrink by 6s.

Open one JSONL file and pick two turns, or select two files together. Choose runs of the same task. Both timelines start at zero and use the same scale. **B − A** is the observed change. The preview withholds differences for conflicting timestamps and flags incomplete turns. Use **Save offline app** on the comparison page to download it separately from the single-turn profiler.

[What would you investigate next?](https://github.com/Yanyadua/waitscope/issues/new?template=feedback.yml) One sentence is enough. Please keep your logs private.

## Open a log

1. Open the [web app](https://yanyadua.github.io/waitscope/) or download [waitscope.html](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.html) and open it directly. Both work without an account or API key.
2. Drop one UTF-8 `.jsonl` file. Common locations are `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` and `~/.claude/projects/<project>/*.jsonl`.
3. Open the turn picker to sort by elapsed time, longest gap or coverage. Select a call, then drag the slider. The gold section marks newly uncovered time.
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

`npm run build` regenerates the web app, puzzle, comparison preview and README diagram. `npm run check` checks the output and runs tests, including 1,000 random interval sets and 500 pairs of turns. `npm run dist` also writes the single-turn HTML and CLI to `dist/`. The comparison page is self-contained at `docs/compare/index.html`. No install step.

Contributions that improve format support are welcome. Please include a tiny **synthetic** fixture and an expected measurement. [MIT](LICENSE) · Independent project by [Yanyadua](https://github.com/Yanyadua).
