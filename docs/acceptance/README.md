# 验收记录（docs/acceptance）

本目录保存可复核的文字结论、测试命令与极少量关键截图；业务代码不依赖这里。

## 验收截图策略（task #86）

- 验收截图默认放在 Raft 任务对话/附件，不整批提交进 `docs/acceptance/pr-NN/`。
- 确实需要入库时，每个 PR 最多保留 1–2 张关键截图，并在对应 `summary.md` / `README.md` 写明保留理由；其余截图只在 `summary.md` 记录验证结论、测试命令与本地生成位置（截图输出目录已 gitignore）。
- 优先复用已有 PR 目录下的 `summary.md` 补充结论，不要为每张截图新增 PNG；避免反复提交大体积图片。
- Web 截图由对应 `nsh test --target web` 测试在 `apps/web/.nsh/web-screenshots/` 等本地目录生成；需要复查时重新运行测试即可。

## 当前保留

- `pr-90/`（#80 圣诞积雪压顶）：按上述策略保留 2 张关键截图（宽屏访客首页与窄屏外观设置页）作为入库示例，其余宽窄开启/关闭对比图由 `apps/web/tests/appearance-screenshots.test.tsx` 本地生成；保留理由见该目录 `README.md`。
- `pr-60/`、`pr-81/`、`pr-85/`：保留 `summary.md`（及 `pr-60/summary.json`）验证结论；历史 PNG 已按 #86 策略从工作树移除，可在 git 历史中查看或由对应测试重新生成。
- `web-local-store/`：Web 本地存储分析与验收结论（无截图）。
- 历史 PR #29 / #36 / #42 / #45 / #56 的截图目录已移除（原目录只有 PNG）；需要时请从 git 历史查看或重新运行对应测试。
