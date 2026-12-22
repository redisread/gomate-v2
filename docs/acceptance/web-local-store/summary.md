# Web 本地存储验收证据（task #76 / PR 3）

## 实现

- `packages/app/src/local-store/idb-store.ts`：`IdbLocalStore` 实现 `LocalStore` 同一接口，单 object store `records`，主键 `["ns", "k"]`，值按 JSON 文本存取（与 memory / native 后端数据形状一致）；数据库名 `gomate-local:<userId>`。
- `scan` 使用 `IDBKeyRange.bound` 构造 `[table, key]` 范围与 cursor，支持 `prefix` / `start` / `end` / `reverse` / `limit` 语义；`batch` 单 readwrite 事务；`clear` 清空该用户分区；`destroy()` 关闭连接并 `deleteDatabase`。
- `createWebLocalStoreHost()`：有 IndexedDB 时按用户打开数据库，缺失或打开失败（隐私模式等）回退到内存 store，登出 `destroy` 清空/删库；`db.onversionchange` 自动关闭连接，避免其它标签页登出删库被阻塞。
- `apps/web/App.tsx`：生产 Web 入口把 `createWebLocalStoreHost()` 传给 `GoMateApp localStore`；Web 上退出活动清缓存与全量快照剪枝路径同样生效。
- `navigator.onLine` 仅作提示：请求失败仍由 outbox 的 transient 失败退避重试处理，不会误判为永久失败。

## 截图

- 生成命令：`cd apps/web && pnpm exec nsh test --target web --filter web-local-store-screenshots web-local-store-screenshots.test.tsx`（390×844；用例在 headless 下同样断言通过）。
- `web-01-offline-readable.png`：Web host 注入后断网显示离线横幅，缓存会话与小满「到了吗」仍可读。
- `web-02-offline-queued.png`：断网发送「Web 本地队列消息」进入待发送气泡并显示「发送中…」，服务端未收到请求。
- `web-03-recovered.png`：恢复网络后自动送达一次，待发送气泡消失，离线横幅消失。

## 自动测试

- `apps/web/local-store-idb.test.ts`：4 passed — fake IndexedDB 覆盖 JSON 存取、表隔离、`prefix` / `start` / `end` / `reverse` / `limit` / 空范围扫描、`batch` 序列化失败前不落盘、`clear`、`destroy` 删库后重开为空；`WebLocalStoreHost` 在 IndexedDB 可用时使用数据库、缺失或 open 失败时回退内存。
- `apps/web/local-app-offline.test.tsx`：8 passed — 在原 7 项（离线可读、入队/恢复、永久失败重试与丢弃、退出未发送确认、退出活动清缓存、显式刷新/回前台剪枝）基础上新增 `web local store host` 的离线缓存、入队「发送中…」与恢复送达用例。
- `apps/web/local-store-idb-browser.test.ts`：平台 IndexedDB 存在时执行真实读写/批量/前缀/边界/倒序/删除/清空/删库重开；nsh 测试运行时没有 IndexedDB，headless 走内存回退分支。
- `apps/web/web-local-store-screenshots.test.tsx`：Web host 截图用例（headless 断言通过，`--target web` 生成 PNG）。
- 真实浏览器抽查：用 esbuild 打包 `idb-store.ts` 后在 headless Google Chrome（真实 `indexedDB` / `IDBKeyRange`）中执行 `put`、`batch`、`get`、`scan`（含 emoji 键、prefix、bound、reverse+limit）、`delete`、`clear`、`destroy` 后重开、`createWebLocalStoreHost`，结果：
  `{"ok":true,"dbName":"gomate-local:u-chrome-…","schema":{"version":1},"all":["conv-a","conv-b","conv-b:2","conv-😀"],"prefix":["conv-b","conv-b:2"],"bounded":["conv-b"],"reversed":["conv-😀","conv-b:2"],"deleted":null,"cleared":[],"afterDestroy":null,"hostValue":{"version":3}}`
- 回归：`pnpm test` 全量 Web 406 passed / 0 failed（含 `App.test.tsx` 4 passed，生产入口注入 Web host 无回归）、API 184 passed；`pnpm fmt:check`、`pnpm knip`、`pnpm typecheck`、`turbo run lint`、`pnpm build`、`turbo run openapi:check`、desktop/mobile `nsh check` 通过；Web 产物 bundle 含 `gomate-local:` 与 `indexedDB`。
