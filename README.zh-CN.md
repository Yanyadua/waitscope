# Waitscope

**Codex** 或 **Claude Code** 一轮任务等了很久，应该先查哪一步？Waitscope 根据本地日志给出排查建议、计时依据和一个可以复测的办法。浏览器和命令行都能离线使用。

**[打开中文演示](https://yanyadua.github.io/waitscope/?lang=zh)** · [下载离线网页](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.html) · [下载命令行版](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.mjs) · [English](README.md)

**[64 秒还是 16 秒？做个小实验](https://yanyadua.github.io/waitscope/try/zh/)** · [两轮对比](https://yanyadua.github.io/waitscope/compare/?lang=zh) · [多轮复测](https://yanyadua.github.io/waitscope/compare/?repeat=1&lang=zh)

这轮任务用了 120 秒，六个调用加起来却有 180 秒。把重叠区间合并后，调用实际覆盖了 100 秒。如果只能把一次调用缩短一半，选哪条能空出更多时间？

[![合成示例，终端 6 缩短一半，工具覆盖少 8 秒，影响超过其他单次调用](assets/example.svg)](https://yanyadua.github.io/waitscope/?lang=zh)

打开[合成示例](https://yanyadua.github.io/waitscope/?lang=zh)，把滑块留在 50%，依次点两行试试。

| 选择 | 原始跨度 | 从末尾裁去 | 仍被其他调用覆盖 | 覆盖减少 |
| --- | ---: | ---: | ---: | ---: |
| 终端 #2 | 64 秒 | 32 秒 | 29 秒 | **3 秒** |
| 终端 #6 | 16 秒 | 8 秒 | 0 秒 | **8 秒** |

这个例子里，较短的调用反而值得先看。模拟时固定所有调用的起点。真实提速还取决于调用之间的依赖和调度，不能把覆盖减少量直接当成节省的时间。

## 工具早就返回了，为什么还在等？

换一个[合成示例](https://yanyadua.github.io/waitscope/?example=after&lang=zh)。整轮 60 秒，最后一个工具在第 20 秒就已返回。把最长的调用减半，覆盖只减少 3 秒。**应该先看工具返回后的 40 秒。**

工具返回 38 秒后，日志记录了最终回复。再过 2 秒，本轮结束。主要等待发生在回复记录之前。这个时间点无法区分模型生成、流式输出、网络传输和其他未记录的步骤。

可以这样验证。找一个能安全重复的任务，固定模型和输入，分别按原要求和「只答三行」各跑几次。选工具调用相近的轮次，比较末次返回后时长的中位数。若变化很小，就转查其他因素。排查建议来自[本地计时规则](METHOD.md#choosing-what-to-check)。调用配对不全或时间戳冲突时，工具会解释为什么暂时无法排序。

## 改完之后，这一轮快了吗？

打开[会话对比](https://yanyadua.github.io/waitscope/compare/?lang=zh)。在合成示例里，B 轮的调用跨度加起来**多了 8 秒**，整轮用时却**少了 18 秒**。工具覆盖少了 12 秒，调用之间的空档少了 8 秒，但末次返回后又多等了 2 秒，抵消了一部分改善。

可以从一份 JSONL 日志中选两轮，也可以一次选择两份文件。建议挑选相同任务的两次运行。两条时间轴都从零开始，使用同一刻度。**B − A** 表示观测到的差值。时间戳冲突时不计算差值，轮次不完整时会提示。[下载离线对比页](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope-compare.html)可使用两轮对比和多轮复测。

**多跑几次，差异还在吗？** 打开[多轮复测](https://yanyadua.github.io/waitscope/compare/?repeat=1&lang=zh)。[合成日志](examples/repeat.jsonl)中，A 组选 `1,3,5`，B 组选 `2,4,6`。末次返回后的等待中位数从 40 秒降到 16 秒。B 组最慢的一轮用了 18 秒，仍短于 A 组最快的 38 秒。把右上角指标切到「工具覆盖」，两组的中位数都是 10 秒。

[你下一步准备排查什么？](https://github.com/Yanyadua/waitscope/issues/new?template=feedback.yml) 一句话就好，请勿附上真实日志。

## 分析自己的会话

1. 打开[在线版](https://yanyadua.github.io/waitscope/?lang=zh)，或下载 [waitscope.html](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.html) 后双击打开。无需登录，也不需要 API 密钥。
2. 拖入一个 UTF-8 编码的 `.jsonl` 文件。Codex 常见位置为 `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`，Claude Code 常见位置为 `~/.claude/projects/<项目>/*.jsonl`。
3. 展开「判断依据」查看四段时间。青绿色标出建议先查的空档。选择一次调用并拖动滑块，金色标出模拟后新增的空档。
4. 点击 **保存 SVG** 或 **复制摘要**，分享计时结果。分享前仍需检查时间分布是否敏感。

也可以先看 [Claude Code 并发示例](https://yanyadua.github.io/waitscope/?example=claude&lang=zh)。Codex 示例的第三轮展示了时间戳冲突时的处理方式。[全部样例](examples/)均为合成数据。想复现对比页的数字，可以同时打开 [codex.jsonl](examples/codex.jsonl) 和 [compare.jsonl](examples/compare.jsonl)，两边都选第一轮，把 120 秒的那轮放在 A。

## 命令行

下载 [waitscope.mjs](https://github.com/Yanyadua/waitscope/releases/latest/download/waitscope.mjs)，使用 Node.js 20 或更高版本运行。无需安装其他包。

```sh
node waitscope.mjs --demo --zh
node waitscope.mjs session.jsonl --list --zh
node waitscope.mjs session.jsonl --turn 2 --html --zh > turn.html
node waitscope.mjs session.jsonl --turn 2 --svg --zh > turn.svg
node waitscope.mjs --json - < session.jsonl
```

默认输出 Markdown 摘要，优先选择有正时长配对调用、耗时最长的一轮。`--json` 默认列出全会话，`--turn N` 可选定一轮，编号从 1 开始。`--html` 导出的交互报告仅包含选中轮次和内置示例。工具只读取主动传入的文件或标准输入。

## 时间轴能说明什么

| 指标 | 含义 |
| --- | --- |
| 跨度 | 工具发起到收到对应结果的时间，可能包含审批、排队等等待。 |
| 覆盖 | 至少一个配对调用处于打开状态的总时间，重叠的每一毫秒只计一次。 |
| 并行 | 至少有两个调用同时打开的时间。三路并发一秒，并行时长增加一秒，直接相加则会多算两秒。 |
| 独占 | 只有这个调用打开的时间。滑块会从调用末尾裁剪，计算有多少独占区间被移除。 |
| 空档 | 没有配对调用覆盖的时间。仅凭日志，无法区分模型生成、网络延迟、用户输入和缺失事件。 |

部分 Codex 工具有独立的 `Wall time`。页面会把它与事件跨度并列显示，两者的差额不能直接归为审批等待。轮次计时明显冲突时，会保留可用的客户端报告时长并停用重叠分析。缺少返回事件的调用不会自动补齐。

## 数据与隐私

解析在本地工作线程完成。网页没有统计脚本，不把会话写入浏览器存储，内容安全策略禁止网页发起数据连接。在线版由 GitHub 提供页面，访问时会请求网页本身。敏感会话建议使用下载的离线版。

导出保留相对时间、通用工具类别和数据质量提示。原始对话、命令、参数、工具输出、具体工具名、标识符、文件名和绝对时间戳都不写入报告。时间分布本身也可能具有辨识性。**请勿在 Issue 中上传真实日志。**

## 本地开发

```sh
git clone https://github.com/Yanyadua/waitscope.git
cd waitscope
node bin/waitscope.mjs --demo --zh
npm run check
npm run dist
```

`npm run build` 重新生成主页面、小实验、对比页和 README 图表。`npm run check` 会校验构建结果并运行测试，其中包括 1,000 组随机时间轴和 500 对合成轮次。`npm run dist` 在 `dist/` 生成离线单轮页、对比页、命令行文件和 SHA-256 校验表。

[格式、算法与限制](METHOD.md) · [MIT 许可证](LICENSE) · [Yanyadua](https://github.com/Yanyadua)
