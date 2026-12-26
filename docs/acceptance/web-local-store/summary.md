# Web 本地存储验收证据（task #76 / PR 3 修复）

## 根因与修复

原实现把 IndexedDB 逻辑放在 `packages/app/src/local-store/idb-store.ts`，但 nsh Web
构建的业务 JS 运行在 WASM/JS 沙箱 realm，`globalThis.indexedDB` / `IDBKeyRange`
不存在，`createWebLocalStoreHost()` 实际一直回退内存 store；之前的 `store=web`
测试、截图与主世界 esbuild 抽查都没有经过真实 nsh 运行时，因此没有暴露问题。

修复后：

- `apps/web/host.js`（页面主世界）：实现 `idb.open` / `idb.get` / `idb.put` /
  `idb.delete` / `idb.scan` / `idb.batch` / `idb.clear` / `idb.destroy`。每个用户一个库
  `gomate-local:<userId>`，单 object store `records`，主键 `["ns", "k"]`，值保存为 JSON
  文本；`scan` 用 `IDBKeyRange.bound` + cursor 支持 `prefix` / `start` / `end` / `reverse`
  / `limit`；`batch` 先校验全部操作再在单个 readwrite 事务写入；连接按库缓存，
  `onversionchange` 自动关闭并移除连接；`destroy` 关闭连接并 `deleteDatabase`。
- `apps/web/nsh.json`：`capabilities.host` 白名单加入 `idb.*`。
- `packages/app/src/local-store/idb-store.ts`：`IdbLocalStore` 改为 app 侧桥接，
  所有读写通过 `host.call("idb.*", ...)` 调用主世界 host；值在 app 侧编码/解码 JSON，
  `batch` 在调用 host 前先序列化全部值；仅在 host 桥不可用或 `idb.open` 失败（隐私模式
  等）时回退会话内内存 store，登出 `destroy` 清空/删库。
- `apps/web/App.tsx`：生产 Web 入口仍把 `createWebLocalStoreHost()` 传给
  `GoMateApp localStore`，现在真实走主世界 IndexedDB；退出活动清缓存、全量快照剪枝
  路径在 Web 上同样生效。
- `navigator.onLine` 仅作提示：请求失败仍由 outbox 的 transient 失败退避重试处理，
  不会误判为永久失败。

旧的主世界 esbuild 抽查脚本与基于内存回退的 `store=web` 截图（原 `web-01..03`）已移除；
离线 UI 验证记录见 PR 2 证据 `docs/acceptance/pr-85/summary.md`（原截图已按 #86 策略移除）。真实浏览器验收以 `host.js` 与
`indexedDB.databases()` 为准。

## 自动测试

- `apps/web/scripts/host.test.mjs`：10 passed（Node test，借助 `scripts/fake-idb.mjs`
  的 fake IndexedDB 直接测试主世界 `host.js`）：
  - JSON 存取、表隔离、`prefix` / `start` / `end` / `reverse` / `limit` / 空范围扫描、
    `batch`（含 put/delete）、`delete`、`clear`、`destroy` 删库后重开为空；
  - `batch` 在任一操作非法时写入前拒绝；
  - 非法库名/表名/参数、未打开数据库、缺少 IndexedDB 时拒绝；
  - 可调用的 `IDBKeyRange` 全局（真实浏览器形态）可工作；
  - 打开失败后清理缓存并可重试；其它标签页删库触发 `onversionchange` 后连接失效、
    需显式重新打开。
- `apps/web/tests/local-store-idb.test.ts`：3 passed — app 侧桥接经 fake host 协议验证 JSON
  存取、扫描、批量、序列化失败前不调用 host、`destroy` 删库重开、桥接缺失/打开失败
  回退内存并清理。
- `apps/web/tests/local-app-offline.test.tsx`：9 passed — 原离线/outbox/退出活动/剪枝用例
  基础上，`store=web` 用例通过 `nsh/test` 的 `host.handlers` 注入 fake `idb.*` 协议，
  断言应用确实调用了 `idb.open`、写入 `gomate-local:<userId>`、离线入队触发
  `idb.batch`、恢复后单次送达；新增登出用例断言 `idb.destroy` 后数据库列表为空。
- 回归：`pnpm test` 全量 Web 404 passed / 0 failed（Node 侧 29 passed）、API 184
  passed；`pnpm fmt:check`、`pnpm knip`、`pnpm typecheck`、`turbo run lint`、
  `pnpm build`、`turbo run openapi:check`、desktop/mobile `nsh check` 通过。

## 真实浏览器验证

用临时脚本在真实 headless Google Chrome 页面主世界加载 `apps/web/host.js` 模块（不经过
esbuild 或 app 桥），通过 `createHost().call("idb.*")` 操作真实 IndexedDB，然后
`Page.navigate` 重载页面再次读取：

- `indexedDB.databases()` 出现 `gomate-local:u-chrome-host`；
- 重载后 `idb.open` + `idb.get` 读回 `{"version":1}`，`idb.scan` 仍有
  `["conv-a","conv-b","conv-b:2"]`，证明缓存跨页面加载持久化；
- `idb.destroy` 后 `indexedDB.databases()` 不再包含该库。

输出：

```json
{"ok":true,"first":{"prefix":["conv-b","conv-b:2"],"bounded":["conv-b"],"reversed":["conv-b:2","conv-b"],"databases":["gomate-local:u-chrome-host"]},"reload":{"schema":{"version":1},"keys":["conv-a","conv-b","conv-b:2"],"before":["gomate-local:u-chrome-host"],"after":[]}}
```

构建产物抽查：`apps/web/dist/host.*.js` 含 `idb.open` / `idb.scan` 等主世界实现，
`apps/web/dist/app.*.js` 含 `idb.open` / `idb.scan` / `idb.batch` 与 `gomate-local:`，
`dist/index.html` 引用该 host 脚本。


后续 task #78（回退可诊断与 LocalStore 共享契约测试）见
[robustness.md](robustness.md)。
