# GoMate 原生登录：登录页与同意页设计（/login?oauth_query · /consent）

> **历史归档**：本文记录早期浏览器 OAuth 登录与 `/consent` 前端链路，当前不再作为 Web 功能实现。现行原生端已改用应用内 `POST /v1/auth/native/sign-in` 与 `POST /v1/auth/native/sign-up`，OAuth token 刷新与撤销由原生运行时直接调用 API。

状态：历史设计稿，供回溯 #8 的实现决策；已按 Better Auth 1.7.31 实际行为修订（2026-12-19，PR #9 验收结论，见 §10）。口径依据：`docs/api-contract-phase1.md` §8。
2026-12-20 起：原生端（iOS / 桌面）默认改为 App 内邮箱密码登录（`POST /v1/auth/native/sign-in|sign-up`，见契约 §8「原生账号动作」），不再经系统浏览器。本文件的 `/login`、`/consent` 页面与 OAuth 2.1 浏览器授权流程已从 Web 前端下线，仅保留本文作为历史设计记录。OAuth token、revoke 和发现端点仍作为原生兼容 API 契约提供。

## 1. 这两页在做什么

OAuth 浏览器授权流程中，原生端用系统浏览器完成登录，浏览器里的页面就是 Web 的 `/login` 与 `/consent`。走这一流程时原生端看不到密码；原生 App 自身登录/注册的默认路径已改为 App 内表单直连公开 API（契约 §8），密码经 HTTPS 发往自家接口，不经过浏览器与同意页。

- `/login?oauth_query=…`：用户未登录时由 `authorize` 跳转过来。登录成功后不进入任何业务页，直接进入同意页（或按插件返回的跳转继续）。
- `/consent?oauth_query=…`：告诉用户「哪个应用」要「用你的 GoMate 账号」，用户只需做一个决定：**允许并回到 GoMate**，或 **取消**。

地址形式：Better Auth 1.7.31 的 `authorize` 实际 302 到 `/login?<签名 query>` 与 `/consent?<签名 query>`（签名参数直接作为页面自身的查询串）。页面同时接受这种原始形式和 `?oauth_query=<编码后的原值>` 包装形式；页面内部跳转（登录 → 同意、换号 → 登录）统一用 `oauth_query=` 包装，避免与普通登录的 `?next=` 混淆。下文的 `oauth_query` 泛指这两种形式的签名查询原值。

设计原则：这是信任时刻，不是注册漏斗。一屏、一件事、说实话；不诱导，不堆条款，不出现 Web 的底栏与导航。

## 2. 共同视觉约束

- 单列，内容区最大宽度 420px，垂直居中偏上（顶部留 12–15vh 或安全区）；窄屏（≤480px）左右留 20px。
- 页头只有文字标识「GoMate」与一行页标题；不放底栏、不放城市切换、不放返回活动的链接。
- 只用现有设计系统的字级、间距、圆角与语义色（`text-foreground`、`text-muted-foreground`、`bg-primary`、`text-destructive` 等，沿用 `packages/app` 既有 token）；不新增品牌色。
- 状态用文字表达，不只靠颜色；按钮禁用与加载中不改变宽度（「允许并回到 GoMate」↔「正在回到 GoMate…」）。
- 焦点始终可见；尊重 `prefers-reduced-motion`。
- 所有页面语言为简体中文，与 Web 一致。

## 3. `/login?oauth_query=…`（或 `/login?<签名 query>`）

沿用现有登录页结构与字段（邮箱、密码、登录按钮、注册入口），只做三处调整：

| 位置 | 无 `oauth_query`（Web 现有） | 有 `oauth_query`（原生） |
|---|---|---|
| 标题 | 登录 GoMate | 登录 GoMate |
| 副文案 | 使用邮箱和密码登录后，会回到刚才的活动。 | 登录后，会回到 GoMate 应用。 |
| 登录成功后 | 回到 `next` 指定的业务页 | 进入 `/consent?oauth_query=<原值>`（若插件直接 302 到 consent 则跟随） |

行为要求：

1. `oauth_query` 原样透传，不解析、不修改、不截断；注册链接带上同一 `oauth_query`（注册成功后的去向与登录成功一致）。
2. 不读取、不信任 `next`；有 `oauth_query` 时忽略 `next`。
3. 校验失败（`invalid_credentials`、`email_taken`、`validation_failed`、`rate_limited` 等）在原位显示既有错误文案，`oauth_query` 保持不变。
4. 页脚一行弱化文字：「不是你操作的？关闭此页即可。」——用户关闭标签页回到原生端，由原生端显示「已取消登录」。不提供「取消并回应用」的假跳转。
5. 若 `oauth_query` 缺失但路径带 `oauth_query=`（空值），按普通登录页处理；若登录成功后进入同意页发现无效或过期，按 §5 处理。
6. 判定「有 oauth 上下文」：带 `oauth_query=`（非空），或原始查询串里同时有 `client_id` 与 `sig`/`response_type`。普通 `?next=` 登录不受影响。

## 4. `/consent?oauth_query=…`（或 `/consent?<签名 query>`）

### 4.1 信息层级（自上而下）

1. **页头**：`GoMate` 文字标识。
2. **标题**（2xl/24px，semibold）：
   > 允许「{app_name}」使用你的 GoMate 账号？
   > `app_name` 取自 OAuth 客户端的公开名称（`GET /v1/auth/oauth2/public-client?client_id=…` 的 `client_name`，需已登录）。桌面和移动共用一个客户端 `gomate-native`，注册名称为「GoMate 客户端」；字段缺失或查询失败时回退「GoMate 应用」；客户端未知或已禁用（404）进入 §5「异常返回地址」阻断态，不展示同意按钮。
3. **说明**（base/16px，muted）：
   > 允许后，{app_name} 会以你的身份使用 GoMate：查看和修改你的资料、活动与消息。它不会拿到你的密码。
4. **权限清单**（Better Auth 1.7.31 没有单独的「同意信息」接口：scope、`redirect_uri`、`state`、`exp` 读自 `authorize` 留下的签名查询；页面不验证签名，服务端在提交时校验。下列为固定映射，未知 scope 不展示也不报错）：
   - `profile` + `email` → 「查看你的昵称、头像和邮箱」
   - `offline_access` → 「在这台设备上保持登录（30 天）」；其下一行小字（sm，muted）：「在应用里退出登录，或在这里取消，都会让它立即失效。」
   - 仅 `profile` 时只显示第一条的对应部分（「查看你的昵称和头像」）。
5. **回到哪里**（关键安全信息，独立一块浅底容器）：
   - 标签（sm，muted）：「授权后会回到」
   - 值（等宽或中等字重，完整显示，可换行，不截断）：完整 `redirect_uri` 文本，例如 `gomate-auth://auth/callback`。
   - 只有当返回地址是 GoMate 自己的 scheme（`gomate-auth://auth/callback` 或 `gomate://auth/callback`）时才显示本节与允许按钮；否则进入 §5 的「异常返回地址」阻断态。
   - 客户端检查只是防御纵深（异常地址在客户端就阻断、不发提交请求）；服务端白名单与签名校验才是权威。
6. **当前账号**（sm，muted，底部署名）：
   > 当前账号：{email 或 昵称}
   > 换一个账号
   「换一个账号」为文字按钮：调用退出登录后跳回 `/login?oauth_query=<原值>`，由用户在浏览器里换号登录；不得清除 `oauth_query`。
7. **操作区**（垂直排列，主按钮在上，或窄屏铺满）：
   - 主按钮（实心主色）：「允许并回到 GoMate」
   - 次按钮（中性/文字）：「取消」

### 4.2 两条路径

- **允许**：按钮进入禁用态并显示「正在回到 GoMate…」；调用 `POST /v1/auth/oauth2/consent`，提交 `{ accept: true, oauth_query }`（scope/claims 由插件按原请求补齐，页面不回传）。服务端返回 `{ redirect: true, url }`，`url` 为 `gomate-auth://auth/callback?code=…&state=…`；页面校验 `url` 仍是 GoMate 自己的回调且 `state` 与请求一致后，把它交给原生应用，原生端接手完成令牌交换。若调用失败（网络或 5xx）：留在本页，按钮恢复，上方显示错误文案「操作未成功，请稍后重试」；`oauth_query` 未变。若服务端返回过期/无效（见 §5）：切到过期态。
- **取消**：调用 `POST /v1/auth/oauth2/consent`，提交 `{ accept: false, oauth_query }`，服务端返回带 `error=access_denied&state=…` 的回调地址；页面把它交给原生应用，原生端显示「已取消登录」并可再次发起。取消是低承诺动作，不需要二次确认弹窗。若调用失败：同样留在本页并显示错误文案。
- **交回应用后的终态（Web 运行时）**：NSH Web 没有顶层地址跳转，`openUrl` 在新标签页把回调地址交给系统 scheme，原标签页不离开。因此 `openUrl` 成功后原标签页进入终态，**不再渲染允许/取消/换号，也不再发任何请求**：
  - 允许成功：标题「正在回到 GoMate…」，正文「已交给 GoMate，可以关闭这个标签页了。」，按钮「关闭页面」。
  - 取消成功：标题「已取消授权」，正文「已交给 GoMate，可以关闭这个标签页了。」，按钮「关闭页面」。
  - `openUrl` 失败（包括被弹窗拦截）：按提交失败处理——留在就绪页、按钮恢复、显示「操作未成功，请稍后重试」，可再次点击。
  - 若宿主/运行时以后支持直接顶层跳转，可改为直接跳回，不再需要终态页。

两次提交期间都要防重复点击（busy 态）；不自动重试 POST。

**再次授权**：浏览器已有会话且该账号已同意过此客户端时，Better Auth 的 `authorize` 会直接 302 到 `gomate-auth://auth/callback?code=…&state=…`，不再经过 `/login` 或 `/consent`——这是正常的二次登录路径，不另做页面。

## 5. 状态与失败

| 状态 | 触发 | 页面表现 |
|---|---|---|
| 加载中 | 进入 `/consent`，正在读取会话与客户端名称 | 标题位显示「正在确认应用信息…」（muted），按钮区不渲染；不显示骨架闪烁。 |
| 未登录 | 会话接口返回未认证（会话丢失/过期） | 立即跳转 `/login?oauth_query=<原值>`，不展示错误。 |
| 已过期 / 无效 | 查询缺少 `exp` 或已过期，或提交返回过期、签名无效、已使用（10 分钟有效） | 标题：「登录请求已过期」；正文：「请回到 GoMate 重新登录。」；不提供重试按钮；底部弱化文字：「可以关闭这个标签页了。」并提供「关闭页面」按钮（`window.close()`，失败无副作用）。 |
| 异常返回地址 / 客户端不可用 | `redirect_uri` 的 scheme/路径不是 GoMate 自己的回调（防御纵深；服务端白名单应已拦截），或客户端未知/已禁用（404） | 标题：「无法继续」；正文：「这个登录请求的返回地址不是 GoMate 应用。请不要继续，关闭此页后回到 GoMate 重新登录。」；**不显示允许按钮**，只有「关闭页面」。不用红色恐吓式弹窗，用普通正文 + destructive 语义色标题。 |
| 已交给 GoMate（允许） | 允许提交成功且回调已交给系统 | 标题：「正在回到 GoMate…」；正文：「已交给 GoMate，可以关闭这个标签页了。」；只有「关闭页面」，无允许/取消/换号。 |
| 已取消授权（取消） | 取消提交成功且回调已交给系统 | 标题：「已取消授权」；正文：「已交给 GoMate，可以关闭这个标签页了。」；只有「关闭页面」，无允许/取消/换号。 |
| 提交失败（网络/5xx/弹窗被拦） | 允许或取消接口报错，或回调地址未能交给系统 | 留在本页，按钮恢复可点，操作区上方显示「操作未成功，请稍后重试」；保留已加载内容。 |
| 重复提交 | busy 中再次点击 | 忽略点击。 |

## 6. 安全与隐私要求（验收项）

1. 页面不渲染任何服务端返回的 HTML；`app_name`、`redirect_uri`、scope 文本一律按纯文本转义输出。
2. 同意信息与提交只走同源 `/v1/auth/oauth2/*`；`oauth_query` 不写入日志、不放进 `localStorage`/`sessionStorage`、不进 URL 之外的地方；页面跳转后即丢弃。
3. 页面不加载第三方脚本、不嵌第三方图片或字体，遵守现有 CSP（`connect-src 'self'` 等）。
4. 「异常返回地址」阻断在客户端执行一次（与服务端白名单互为兜底）；阻断态下不得调用同意提交接口。客户端对 `redirect_uri`、`exp`、回调 `state` 的检查只是防御纵深，服务端校验签名、白名单与回调一致性才是权威。
5. 同意页与登录页都不读取 `next`，不因 `oauth_query` 进入业务页面。
6. 不展示「已登录其他账号」之类的推断信息；当前账号只取会话接口返回的本人邮箱/昵称。

## 7. 可访问性与响应式

- 标题用 `<h1>`；权限清单用列表；「回到哪里」的返回地址完整可读（不靠省略号）。
- 键盘顺序与视觉顺序一致：换一个账号 → 允许 → 取消（当前 NSH View 不支持 `tabIndex`，不为键盘顺序调整视觉层级）。不自动聚焦主按钮；Enter 不默认可触发「允许」（需聚焦后激活，避免误触）。
- 文字放大到 200% 不截断、不横向滚动；长邮箱与长 `redirect_uri` 正常换行。
- 移动窄屏按钮 44px 以上触控高度；桌面与移动同一布局，仅内容宽度与间距变化。

## 8. 文案总表

| 位置 | 文案 |
|---|---|
| 登录副文案（oauth） | 登录后，会回到 GoMate 应用。 |
| 登录页脚 | 不是你操作的？关闭此页即可。 |
| 同意标题 | 允许「{app_name}」使用你的 GoMate 账号？ |
| 同意说明 | 允许后，{app_name} 会以你的身份使用 GoMate：查看和修改你的资料、活动与消息。它不会拿到你的密码。 |
| 权限 profile/email | 查看你的昵称、头像和邮箱 |
| 权限 profile | 查看你的昵称和头像 |
| 权限 offline_access | 在这台设备上保持登录（30 天） |
| 权限补充小字 | 在应用里退出登录，或在这里取消，都会让它立即失效。 |
| 返回地址标签 | 授权后会回到 |
| 当前账号 | 当前账号：{account} |
| 换号 | 换一个账号 |
| 主按钮 | 允许并回到 GoMate |
| 主按钮加载 | 正在回到 GoMate… |
| 次按钮 | 取消 |
| 加载 | 正在确认应用信息… |
| 过期标题 | 登录请求已过期 |
| 过期正文 | 请回到 GoMate 重新登录。 |
| 过期页脚 | 可以关闭这个标签页了。 |
| 关闭按钮 | 关闭页面 |
| 异常地址标题 | 无法继续 |
| 异常地址正文 | 这个登录请求的返回地址不是 GoMate 应用。请不要继续，关闭此页后回到 GoMate 重新登录。 |
| 提交失败 | 操作未成功，请稍后重试 |
| 终态（允许）标题 | 正在回到 GoMate… |
| 终态（取消）标题 | 已取消授权 |
| 终态正文 | 已交给 GoMate，可以关闭这个标签页了。 |

## 9. 开发交接

- 路由：`/login` 与 `/consent` 都在 Web SPA 路由表内（`run_worker_first` 下由严格回退规则交给 `/index.html`）；`/consent` 不带 `oauth_query` 时与过期态同样处理。
- 读取点（Better Auth 1.7.31 没有单一的同意信息接口）：
  - `GET /v1/auth/get-session` → 当前账号（邮箱优先，其次昵称/名称）；返回空即未登录。
  - `GET /v1/auth/oauth2/public-client?client_id=…`（需已登录）→ `client_name` 作为 `app_name`；未知/禁用返回 404，走异常阻断态；未登录 401，跳登录；其他失败回退「GoMate 应用」。
  - `redirect_uri`、scope、`state`、`exp` 读自签名查询，页面不验证签名；提交只发 `{ accept, oauth_query }`，服务端校验签名、过期与白名单并按原请求补齐 scope/claims。
- 原生客户端 `gomate-native`（`application_type: "native"`、`token_endpoint_auth_method: "none"`、`redirect_uris: ["gomate-auth://auth/callback"]`、scope `profile email offline_access`）在 preview 与生产 D1 各种入一行，`name` 为「GoMate 客户端」。种子脚本须幂等并提交在仓库内；preview 可直接执行，生产执行随生产迁移另行确认。若日后希望同意页区分「GoMate 桌面端」「GoMate 手机端」，需拆成两个 `client_id`（同 redirect_uri），属后续增强。
- 错误码映射（`packages/app/src/core/messages.ts` / `oauth.ts`）：`consent_expired`/`invalid_oauth_query`/`invalid_signature`/`invalid_grant` 走过期态；`invalid_redirect`/`invalid_redirect_uri`/`invalid_client`/`client_disabled`/`not_found` 以及 HTTP 404 走异常阻断态；401/`unauthenticated` 跳登录；其余走「操作未成功，请稍后重试」。
- 验收证据（#8 交付时附上）：① 正常登录 → 同意 → 回到 `gomate-auth://auth/callback` 的全流程截图或录屏；② 取消路径到达 `access_denied`；③ 过期态与异常地址态截图；④ 窄屏 375px 与桌面宽度各一张。
- 原生端配套（不属于本页）：用户关闭浏览器或取消时显示「已取消登录」；回调收到 `error=access_denied` 时不显示令牌错误，只说明已取消。

## 10. 修订记录

- 2026-12-20（产品决定，任务 #46/#47）：原生 App 改为 App 内登录/注册（公开 API `POST /v1/auth/native/sign-in|sign-up` 直签同一套 opaque 令牌），不再弹出系统浏览器与同意页；本文件描述的 OAuth 2.1 系统浏览器授权流程（`/oauth2/authorize` → `/login` → `/consent` → `/oauth2/token`）从 Web 前端下线，仅保留 OAuth API 端点供原生兼容使用。

- 2026-12-19（PR #9 验收，#8）：按 Better Auth 1.7.31 与 NSH 0.10 Web 运行时实际行为修订——
  1. 进入同意页/原生登录页的地址既可能是 `/login?<签名 query>`、`/consent?<签名 query>`（插件实际 302 形式），也可能是 `oauth_query=` 包装；页面两者都接受，内部跳转统一用 `oauth_query=`。
  2. 去掉「单一同意信息接口 / 原样回传 scope/claims」：改为 `get-session` + `oauth2/public-client` 读取账号与应用名，`redirect_uri`/scope/`exp` 读自签名查询；提交只发 `{ accept, oauth_query }`；客户端校验仅作防御纵深。
  3. 未知/已禁用客户端（404）归入异常阻断态。
  4. 已同意过的账号再次授权直接 302 回应用，属正常二次登录。
  5. 新增 `openUrl` 新标签页运行时的终态页（允许/取消成功后的原标签页状态与文案）；`openUrl` 失败按提交失败处理。
  6. 键盘顺序改为与视觉顺序一致（换一个账号 → 允许 → 取消），不调整视觉层级。
  7. 原生客户端统一命名「GoMate 客户端」（桌面/移动共用 `gomate-native`）；区分端名需拆分客户端，列为后续增强。
