# Web 本地存储健壮性改造（task #78，#76 跟进）

Victor 确认的两项：Web 本地存储回退不再静默、LocalStore 共享契约测试。

## 1）回退可诊断

- 页面主世界 `apps/web/host.js`：
  - 本地存储相关错误统一带机器可读 code：`gomate-local-store:<code>: <message>`（跨 `host.call`
    只保留 message，所以 code 写在消息前缀里）。code 有 `unsupported`（缺少 IndexedDB /
    IDBKeyRange）、`privacy-mode`（`open` 抛错或失败且 error name 为 `SecurityError` /
    `InvalidStateError` / `NotAllowedError`）、`blocked`（`onblocked`）、`open-failed`、
    `not-open`、`idb-error`、`invalid-args`。
  - 新增 host 函数 `localStore.mark({ state, reason, message? })`（已加入 `nsh.json`
    `capabilities.host` 白名单）：设置 `document.documentElement.dataset` 的
    `data-gomate-local-store` / `data-gomate-local-store-reason` /
    `data-gomate-local-store-message`（有 message 时），并写 `globalThis.__gomateLocalStore
    = { state, reason, message? }` 供验收脚本与排查读取。nsh app realm 没有 DOM，所以由主世界
    写页面。
- app 侧 `packages/app/src/local-store/idb-store.ts`（`createWebLocalStoreHost`）：
  - 每次 `open()` 的结果归入 `idb` / `memory-expected` / `memory-error`：
    - `idb`：正常走 IndexedDB（只写标记，不写回退日志）。
    - `memory-expected`：`no-bridge`（无 host 桥 / 嵌入方没有 host / 旧 host 缺 `idb.open`）、
      `unsupported`、`privacy-mode` → 一条 `console.warn`。
    - `memory-error`：`open-failed`、`blocked`、`protocol-error`（`idb.open` 返回非法响应等）
      → 一条 `console.error`（含原因与错误消息）。
  - 同一状态+原因只上报一次（日志与标记都不重复）；状态变化时更新。message 截断到 500 字符
    （与 host 校验一致）。标记调用失败不影响降级可用。
  - 协议响应校验更严格：`idb.open` 必须返回 `{ opened: true }`；`idb.get` / `idb.scan`
    返回结构非法或记录非法按 `protocol-error` 处理（open 阶段回退并报 `memory-error`）。
  - 仓库目前没有客户端诊断/上报通道，因此 unexpected 只走 `console.error`；以后有上报通道可
    在 `report()` 一处接入。不新增任何用户可见 UI，降级后应用照常可用。

| 情况 | state | reason | 日志 | DOM 标记 |
|---|---|---|---|---|
| 正常 IndexedDB | `idb` | `idb` | 无 | `idb` / `idb` |
| 无 host 桥（bridge 为 null、平台无 host、旧 host 无 `idb.open`） | `memory-expected` | `no-bridge` | `console.warn` 一条 | `memory-expected` / `no-bridge` |
| 浏览器无 IndexedDB/IDBKeyRange | `memory-expected` | `unsupported` | `console.warn` 一条 | `memory-expected` / `unsupported` |
| 隐私模式 / 存储被策略禁止（SecurityError 等） | `memory-expected` | `privacy-mode` | `console.warn` 一条 | `memory-expected` / `privacy-mode` |
| `idb.open` 失败 | `memory-error` | `open-failed` | `console.error` 一条 | `memory-error` / `open-failed` |
| `idb.open` blocked | `memory-error` | `blocked` | `console.error` 一条 | `memory-error` / `blocked` |
| 协议响应非法 | `memory-error` | `protocol-error` | `console.error` 一条 | `memory-error` / `protocol-error` |

## 2）LocalStore 共享契约测试

同一份用例 `packages/app/src/local-store/contract-cases.json`（8 个用例）被三端执行：

- memory：`apps/web/tests/local-store-contract.test.ts` → `createMemoryLocalStoreHost()`。
- Web IDB 桥：`apps/web/tests/local-store-contract.test.ts` → `createWebLocalStoreHost` →
  真实 `apps/web/host.js` → `scripts/fake-idb.mjs` fake IndexedDB。每次 open 断言
  `dataset.gomateLocalStore === "idb"`、`__gomateLocalStore` 为 `idb`、IDB 中出现
  `gomate-local:<user>` 库，全过程 `idb.open/get/put/delete/scan/batch/clear/destroy` 与
  `localStore.mark` 均被调用、无 warn/error 日志；用例结束库已删除。
- native SQLite：TS 适配器侧 `createNativeLocalStoreHost` 走 `LocalDb` 模块协议 fake
  （`apps/web/tests/local-db-fake.ts`）；真实 SQLite `Store` 在 `ext/gomate-native/src/local_db.rs`
  的 `shared_contract_suite` 里用同一份 JSON 直接执行（`cargo test`）。

覆盖：get/put/delete 与覆盖写、空串/null/false/0/数组/空容器、特殊字符（引号/反斜杠/换行/
制表/NUL）、unicode 值（中文/emoji）与 BMP unicode 键、大对象（48KB 文本 + 200 条对象）、
scan 的 prefix/start/end/reverse/limit（含 limit=0）、空区间、上下界反转、升序
`last + "\0"` 与降序 exclusive end 续页、`scanAll`、固定宽度消息键数值序、batch 成功全写与
失败不落半截（不可序列化值）、空 batch、clear、表隔离（7 张表同名键互不可见）、
destroy 后重开为空并可继续写。各实现的库/分区隔离另有单测：memory 每次 open 独立空分区；
Web 每用户一个库（`gomate-local:<user>`）且互相隔离；native 每用户一个 SQLite 文件（Rust
单测 `opening_a_user_removes_other_users_files`）。

`host.js` 输入校验测试保留在 `apps/web/scripts/host.test.mjs`（非法库名/表名/key/value/limit/
batch op、未打开数据库、缺 IndexedDB 均拒绝），并新增 error code、`localStore.mark` 校验与
建表标记测试。

## 运行结果（本地，2026-12-22）

- `node --test apps/web/scripts/host.test.mjs`：13 passed / 0 failed。
- `apps/web/tests/local-store-idb.test.ts`：6 passed（含正常 idb 标记、6 种预期回退、4 种异常回退、
  长消息截断）。
- `apps/web/tests/local-store-contract.test.ts`：5 passed（contract 3 个 target + memory 隔离 +
  Web 每用户库隔离）。
- `apps/web/tests/local-app-offline.test.tsx`：9 passed（`store=web` 用例断言 `localStore.mark`
  收到 `{ state: "idb", reason: "idb" }`）。
- `pnpm test`：Web nsh `411 passed / 0 failed`，Web Node 侧 `32 passed`，API `184 passed`。
- `cargo test --manifest-path ext/gomate-native/Cargo.toml`：18 passed（含
  `shared_contract_suite` 跑 8 个共享契约用例）。
- `pnpm fmt:check`、`pnpm typecheck`、`pnpm knip`、turbo `lint`、`pnpm build`、
  `pnpm openapi:check`、desktop/mobile `nsh check` 通过。
- 构建产物抽查：`dist/app.*.js` 含 `localStore.mark` / `memory-expected` / `memory-error` /
  `gomate-local-store:protocol-error`；`dist/host.*.js` 含 `localStore.mark` /
  `gomate-local-store-reason`。

## preview 线上冒烟建议（合并部署后）

1. 正常登录：`document.documentElement.dataset.gomateLocalStore === "idb"`、
   `dataset.gomateLocalStoreReason === "idb"`、`window.__gomateLocalStore` 为
   `{ state: "idb", reason: "idb" }`，控制台无 `[gomate-local-store]` 回退日志，
   `indexedDB.databases()` 含 `gomate-local:<uid>`。
2. 模拟 IndexedDB 不可用（例如主世界删除/覆盖 `IDBKeyRange` 后重新加载或登录）：标记为
   `memory-expected` / `unsupported`，一条 `console.warn`（nsh 前缀 `[nsh]`），应用可继续用。
3. 模拟 `idb.open` 失败（例如主世界覆盖 `IDBFactory.prototype.open` 返回会触发
   `onerror` 的请求）：标记为 `memory-error` / `open-failed`，一条 `console.error`，应用不崩。
