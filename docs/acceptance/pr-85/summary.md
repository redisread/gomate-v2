# PR #85 验收证据：本地存储阶段 2（App 本地优先 + outbox）

- 渲染方式：`cd apps/web && pnpm exec nsh test --target web --filter local-store-screenshots tests/local-app-screenshots.test.tsx`（390×844，真实 Web 目标绘制 PNG；同一测试在无 `--target` 的 headless 模式也断言通过）。
- 截图用例：`apps/web/tests/local-app-screenshots.test.tsx`，使用 `local-app-test-entry.tsx`（注入内存 LocalStoreHost，并通过 host 事件切换测试网络状态）。
- Raft 附件配额当时已用尽至 2027-01-01；截图已按 #86 策略从工作树移除，验证记录保留如下（可在 git 历史中查看或重新运行测试生成）。

## 截图

> 截图文件已按 #86 策略从工作树移除，可在 git 历史中查看或重新运行 `apps/web/tests/local-app-screenshots.test.tsx` 生成；以下保留当时的验收记录。

- `01-local-offline-readable.png`：断网后离线横幅可见，缓存会话与已读消息（小满「到了吗」）仍可读，无错误页。
- `02-local-offline-queued-sending.png`：断网发送「我带水了，稍等」进入待发送气泡，显示「发送中…」，输入框清空，服务端未收到请求。
- `03-local-recovered-delivered.png`：恢复网络后自动发送，待发送气泡消失，消息作为已发送气泡出现一次（服务端按同一 `op_key` 去重），离线横幅消失。
- `04-local-permanent-failure.png`：服务端永久拒绝（`stale_membership`）后显示失败气泡「消息未确认送达」、原因、保留原文提示及「重试本条 / 丢弃」按钮。

## 自动断言

- `local-app-offline.test.tsx`：7 passed — 离线缓存可读 + 离线横幅；断网入队显示「发送中…」且零发送，恢复网络后同一 `op_key` 仅发送一次、无重复气泡；永久失败气泡可重试（同一 `op_key` 重发成功）与丢弃（不发送、正文移除）；有未发送消息退出登录弹出「有未发送消息」确认；退出活动后本地会话缓存被清除、离线不可再读；显式刷新与回前台走全量快照并剪掉服务端已不可见的会话。
- `local-store-client.test.ts`：7 passed — 重连 flush 触发 `onSent` 一次、重复 flush 不重发；`pause()` 后停止调度、`destroy()` 等待并清理分区；发送响应丢失后重启用同一 `op_key` 重放（服务端只存一条消息）；同步中途失败保留已缓存行、重启后补同步无重复；全量快照剪掉缺失会话并清消息、pending outbox 标 `failed(conversation_gone)`，随后增量轮询携带 `updated_since` 且不剪枝；按活动移除本地会话与消息、仅标记该活动 pending outbox；native host 目录与 destroy 行为。
- 其余全量检查见 PR 描述。

## 同步失败 / 重启一致性说明

- 本地写入按表/记录 batch 原子提交；一次多页同步中途失败不会破坏已提交的缓存行（例如 `getConversation` 已刷新而 `listMessages` 失败时，缓存会话与旧消息保留，下次同步按 `after=<最新本地 id>` 继续，不重复插入）。
- 进程重启时 `Outbox.recover()` 把仍处于 `sending` 租约的行恢复为 `pending` 并立即到期；发送成功才在同一 batch 写消息、更新会话预览并删除 outbox 行，因此重放同一 `op_key` 由服务端幂等去重，客户端只会得到一条消息。
- 退出登录 / 会话失效先 `pause()` 停止定时与新的 flush，再 `destroy()` 等待 in-flight flush 结束后删除分区，避免 401 被归类为瞬态后继续重试。
- 退出活动成功后在本地删除该活动的会话与消息，pending outbox 行标记为 `failed(conversation_gone)`；退出确认不再把这类不可投递的行计入「有未发送消息」。
- 登录首屏、显式刷新（`loadConversations(reset=true)`）与 App 回到前台执行全量快照剪枝；前台轮询与 outbox 成功后仍走增量合并，超过 10 页时保留「不剪枝、不推进水位」保护。

## 备份配置现状

- Android：`apps/mobile/nsh.json` 未覆盖 `allowBackup`；nsh 生成的 manifest 默认 `android:allowBackup="false"` 并带 `dataExtractionRules`，云备份不会带走 `gomate-local` SQLite。
- iOS：该 PR 验收时使用 NSH 0.10.1，当时的 `nsh.json` / `ios.infoPlist` 没有按目录排除 iCloud 备份的配置项；当前仓库固定 NSH 0.11.0，`gomate-local` 是否排除仍需以现行 NSH 配置与原生验收为准。彻底排除需在 iOS 原生侧对目录设置 `NSURLIsExcludedFromBackupKey`，不在该 PR 阻塞范围内。
