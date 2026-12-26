# PR #102（#90 未登录首页抽地点结果卡片改版）

## 范围与实现位置

- `packages/app/src/guest-home/guest-home.ts`：新增 `splitGuestDescription(description)` 纯函数，返回 `{ tagline, desc, route }`；按换行拆分、去空白段，`另有路线…` 段落为路线（多段用 `；` 连接），其余段落首段 ≤12 字且至少两段时作为副标题，其余合并为简介正文。
- `packages/app/src/guest-home/GuestHome.tsx`：
  - 结果卡宽窄统一单列（移除宽屏左右分栏与 `drawPanel` 的 `rowCard` 判断）。
  - 横向 16:9 通栏封面置顶：`guest-result-cover`，高度按卡片宽度 `round(width × 9/16)` 计算（1280: 474→267；1000: 330→186；390: 316→178），首字/装饰约按封面高度 ×0.5 / ×0.6 缩放；城市胶囊左上内缩 14px。
  - 内容区：标题 24/28、`guest-result-tagline`（无则不渲染）、`guest-result-desc`（仅简介正文，最多 2 行省略）、`guest-result-route`（`amberSoft` 底 + `amberInk` 字与 13×13 路线图标，最多 2 行省略，无则不渲染）、chips（高 26、间距 6、活动状态 + 最多 2 个玩法标签）、操作行（高 44、间距 10、「查看地点」/「再抽一个」）。
  - 保留不变：牌堆耳朵、雪帽、`guest-fair`、180ms 淡入上移、reduced-motion、焦点落到「再抽一个」、点击行为与既有 testID。
- `docs/design-guest-home.md`：同步更新 §3.3 结果卡、§4 宽屏说明、§5 简介拆分规则与 §6 字级。

## 截图与验收（#86 策略）

按 #86 验收截图策略，仓库最多保留 2 张关键图：

- `01-guest-result-light-1280.png`：1280 桌面亮色，图片封面，验证 16:9 通栏封面、单列布局、城市胶囊、副标题、2 行省略简介、路线条、chips 与按钮行。
- `02-guest-result-dark-390.png`：390 窄屏暗色，无图渐变占位 + 放大首字，验证窄屏单列、暗色 token（卡片/文字/路线条/主按钮）、路线条与按钮行。

其余本地生成截图（`cd apps/web && nsh test --target web guest-result-screenshots.test.tsx`，输出在 gitignored `apps/web/.nsh/web-screenshots/`）：

- `guest-result-light-390.png`：390 窄屏亮色图片封面。
- `guest-result-light-1000.png`：1000 中屏亮色。
- `guest-result-short-390.png`：390 短句无封面，副标题/路线自动收起。

线上验收要点自查：

- 1280 / 1000 / 390：封面均在卡片顶部、宽度撑满内容区、比例 16:9；标题/副标题/简介/路线/chips/按钮在封面下方单列排列。
- 19 条真实深圳地点简介：`splitGuestDescription` 单测覆盖 15 条拆出副标题 + 简介（其中 12 条带路线）、4 条短句仅简介。
- 简介正文最多 2 行省略；`guest-result-desc` 仅含简介正文；无副标题/路线时不渲染对应节点。
- 暗色主题下卡片、文字、路线条与按钮 token 正常；无封面占位正常；chips 可点进详情；再抽一个保留最近避开与焦点行为。

## 自动化验证

- `cd apps/web && nsh test guest-home.test.ts`：15/15 通过（简介拆分单测 + 19 条真实夹具）。
- `cd apps/web && nsh test guest-home.test.tsx`：21/21 通过（新增结果卡结构、行数限制、宽窄单列、封面图/占位、暗色 token、点击/焦点、resize 封面高度重算）。
- `cd apps/web && nsh test --target web guest-result-screenshots.test.tsx`：1/1 通过（生成本地 390/1000/1280 亮色、390 暗色、390 短句截图）。
- 本地全量检查：`pnpm fmt:check`、`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build`、`pnpm knip`、`pnpm openapi:check`、`apps/desktop` 与 `apps/mobile` 的 `nsh check` 均通过。
