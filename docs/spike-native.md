# 原生宿主与登录 spike（#8）记录

> **历史归档**：本文记录早期原生宿主与浏览器 OAuth 登录方案，不代表当前实现。现行原生端已改用应用内 `POST /v1/auth/native/sign-in` 与 `POST /v1/auth/native/sign-up`，OAuth token 刷新与撤销由原生运行时直接调用 API。

状态：历史 spike 记录。对应契约 §8、`docs/design-oauth-consent.md`。

> **现行客户端配置（#103）** 下文记录 #8 当时的实现。桌面与手机现通过 `https://api.gomate.live` 在 App 内登录、注册和访问业务接口。刷新、撤销与分享链接默认使用 `https://gomate.live`。两个宿主的 `network.hosts` 只允许这两个域名和封面来源 `cos.gomate.live`、`images.unsplash.com`。测试可通过 `host.params.auth_base` 和 `host.params.api_base` 显式指定地址。
>
> `SecureStore` 按最终生效的 Web 与 API 源组合保存刷新令牌。启动恢复、401 刷新与退出都只操作该组合的条目。旧版 `refresh_token` 留在钥匙串中，客户端不读取或迁移它，预览用户升级后需重新登录。

## 1. 交付内容

- **Vendored `nsh-oauth2` 0.4.0**（`vendor/nsh-oauth2`，Apache-2.0，上游 commit `75ae25463ac6184dee7323d38231a83d2ab46da7`，仅依赖 NSH 0.11，已适配 0.11.0）：桌面与移动端经 `nsh.json` `dependencies` 以 `--path` 方式引用；`VENDORED.md` 记录来源与移除条件。
- **自建 keychain nshm `ext/gomate-native`**：对外导出 `SecureStore.get/set/delete`。
  - iOS / macOS：`security-framework` 通用密码（`kSecClassGenericPassword`，service `com.gomate.native`）。
  - Windows：`CredWriteW` / `CredReadW` / `CredDeleteW`（`CRED_TYPE_GENERIC`，`CRED_PERSIST_LOCAL_MACHINE`）。
  - Android：`android-native-keyring-store`（Android Keystore）。
  - 错误只包含系统错误码，不包含密钥内容；get 缺失返回 `null`，delete 幂等。
  - 已在 macOS 真实钥匙串上跑通 roundtrip 测试（`cargo test --manifest-path ext/gomate-native/Cargo.toml`，2 passed）；`aarch64-apple-ios`、`x86_64-pc-windows-msvc`、`aarch64-linux-android` 均 `cargo check --target …` 通过。
- **共享原生登录流程**（`packages/app/src/app/native-auth.ts`、`native.tsx`）：
  - PKCE S256；authorize URL（`client_id=gomate-native`、`redirect_uri=gomate-auth://auth/callback`、`scope=profile email offline_access`）；callback 校验 scheme/host/path、`state`、`error=access_denied`。
  - access token 只在内存；refresh token 只进 `SecureStore`（key `refresh_token`），登录成功后先落 keychain 再使用；keychain 写入失败不登录。
  - 启动时用 keychain refresh token 刷新并轮换，新 refresh token 先写 keychain；`invalid_grant` 清掉失效条目；网络错误保留 keychain。
  - 退出登录先调 `/v1/auth/oauth2/revoke`（refresh token、access token），再删除 keychain 条目；离线也会清本地凭据。
  - 桌面等待页提供「取消」（`closeAuthSession`）；用户关闭浏览器或收到 `access_denied` 显示「已取消登录」。
- **宿主**：
  - `apps/desktop`：`nsh/desktop` `Window` + `nsh-oauth2` + `gomate-native`；`nsh.json` 声明 `schemes: ["gomate", "gomate-auth"]`、`openUrl`（https）、`network.hosts`（仅 preview Web/API 域）、`windows: true`。
  - `apps/mobile`：同一套 bridge，无桌面 `Window`；`nsh.json` 同上（不含 `windows`）。
- **历史 Web 登录/同意页实现**（当时涉及 `packages/app/src/{App.tsx,navigation/routes.ts,app/api.ts,core/messages.ts,oauth.ts}`；`oauth.ts` 与 `/consent` 页面现已移除）：
  - `/login?oauth_query=…`：oauth 副文案、页脚、忽略 `next`、`oauth_query` 原样透传到 `/consent?oauth_query=…`（注册同样）；无 oauth_query 时保持原 Web 行为；修复 `Input` 缺 `w-full` 的窄屏溢出。
  - `/consent`：加载 / 未登录跳登录 / 已过期 / 异常返回地址阻断 / 提交失败 / 就绪；允许与取消提交 `{accept, oauth_query}`，成功后 `openUrl` 回调地址；`oauth_query` 不落 storage、不进日志；异常返回地址客户端先拦截且不 POST；`app_name`/`redirect_uri` 作为纯文本渲染。
  - 兼容两种进入形式：Better Auth 实际重定向的 `/consent?<signed params>`（原始 query）与设计稿的 `/consent?oauth_query=<原值>`。
- **API 客户端**：`packages/api-client` 支持显式 bearer `Authorization` 并让 RFC 6749 `{error}` 体映射为 `ApiError.code`。

## 2. Better Auth 1.7.31 实际行为与设计稿差异（请 Steve 确认）

1. **同意页跳转参数形式**：`authorize` 对已登录未同意用户 302 到 `/consent?response_type=code&client_id=…&redirect_uri=…&scope=…&state=…&exp=…&ba_iat=…&sig=…`（原始签名 query），未登录用户 302 到 `/login?<同样原始签名 query>`，而不是 `/login?oauth_query=…`。已同时支持原始 query 与 `oauth_query` 两种形式。
2. **没有单一「同意信息」接口**：1.7.31 没有返回 `{app_name, scopes, redirect_uri, account}` 的端点。当前实现：
   - 会话：`GET /v1/auth/get-session`；
   - 应用名：`GET /v1/auth/oauth2/public-client?client_id=…`（需登录；字段是 **`client_name`**，不是 `name`；缺失回退「GoMate 应用」）；
   - `redirect_uri`/scope/state/`exp`：直接从签名 query 读取并在客户端做返回地址白名单与过期检查（服务端提交时仍校验 `sig`/`exp`）。
   - 提交时只发 `{accept, oauth_query}`，scope/claims 缺省由插件按原请求补齐（设计稿说「原样回传服务端返回的值」，但目前无该返回）。
3. **已同意过的会话再次 authorize**：浏览器带 session cookie 且该用户已同意过时，`authorize` 直接 302 到 `gomate-auth://auth/callback?code=…&state=…`（跳过同意页）；这是正常二次登录路径。
4. **Web 端「跳回应用」实现**：NSH Web 只提供 `openUrl`，运行时映射为 `window.open(url, "_blank")`（新标签页），没有顶层 `location` 跳转 API。真实用户手势下允许后回调 URL 在新标签页交给系统 scheme，原标签页停留在「正在回到 GoMate…」；无对应 app 的浏览器中新标签页为空白。自动化无用户手势点击会被弹窗拦截（`opened=false` 显示提交失败）。建议在设计稿/后续实现中明确这一点（或增加「已交给 GoMate，可关闭此页」提示/原生宿主处理）。
5. **键盘顺序**：设计 §4.1 信息层级把「当前账号/换一个账号」排在操作区之前，而 §7 键盘顺序要求主按钮 → 取消 → 换一个账号；NSH View 无 `tabIndex`，当前按视觉层级渲染（换一个账号在按钮前）。如需严格键盘顺序，请确认是否调整视觉顺序。
6. **预览 D1 缺 `gomate-native` 客户端**：preview API 的 authorize 返回 `invalid_client`；preview 联调需先在 preview D1 种入客户端（本任务未写 preview D1）。本地证据使用本地 D1 + 本地 API/Web Worker 完成。
7. **Android Keystore**：`android-native-keyring-store` 依赖 `ndk_context::android_context()` 已初始化（NSH 运行时/宿主初始化），本机无 Android 设备，未做真机验证。
8. **iOS 打包与真机签名**：本机无 Apple 开发者签名身份/描述文件，也没有连接真机，未完成免费个人 team 真机验证；签名 `.ipa` 需在有 Apple ID/Xcode 的环境按 `nsh package App.tsx --target ios --sign "Apple Development: …" --profile …` 执行。未签名的 iOS 打包本地已通过（见 §3）；CI arm64 macOS job（`runs-on: macos-15`；`macos-14` 已被 GitHub 退役，首次 PR 运行时配置不受支持）安装 rustfmt、设置并断言 `RUSTFMT` 环境变量、做 `cargo fmt --check`、安装 `aarch64-apple-ios` 目标并 smoke 打包未签名 iOS `.app`。NSH 固定 v0.11.0（2026-12-23 由 v0.10.1 升级，见任务 #96）。

## 3. 验证结果

- `ext/gomate-native`：`cargo test` 2 passed（macOS 真实 keychain）；三目标 `cargo check` 通过。
- `apps/web`（历史实现）：`nsh check` 通过；当时 `nsh test` 26 passed（含已移除的 `oauth-pages.test.tsx` 11 个 `/consent` 与 `/login?oauth_query` 流程测试）；`node --test worker/worker.test.mjs` 7 passed；`pnpm --filter @gomate/web run build` 通过。当前 Web 测试位于 `apps/web/tests/`，普通登录链路不包含 `/consent`。
- `apps/desktop`：`nsh check` 通过；`nsh test` 6 passed（真实 vendored `nsh-oauth2` 与 headless 宿主，keychain 用测试替身）：启动刷新轮换且 access token 只在内存、登录 PKCE/S256 校验 + 只存 refresh token + 退出先 revoke 再删 keychain、桌面取消显示「已取消登录」且不换 token、`access_denied` 显示取消且 state 不匹配被拒、`invalid_grant` 清除失效 keychain 条目并提示「登录已失效，请重新登录」、keychain 写入失败不进入已登录。
- `apps/mobile`：`nsh check` 通过；`nsh test` 2 passed（`platform: "ios"` headless，真实 vendored `nsh-oauth2`）：iOS 登录 PKCE + 只存 refresh token + 退出 revoke 顺序；启动刷新轮换与 `invalid_grant` 清除失效条目。
- iOS 未签名打包：`pnpm --filter @gomate/mobile exec nsh package --target ios` 通过（`Building the release runner for iOS devices (6m 35s)`），输出 `apps/mobile/.nsh/out/GoMate.app`：`GoMate` 为 Mach-O 64-bit arm64、`Info.plist` 的 `CFBundleIdentifier=com.gomate.mobile`、`MinimumOSVersion=15.0`、`CFBundleURLSchemes=[gomate, gomate-auth]`；给出预期警告 `GoMate.app is unsigned`。本机 `rustfmt 1.11.0` 在 PATH；`cargo fmt --check` 通过。签名 `.ipa`、免费个人 team 描述文件与真机安装未验证。
- 本地真实 API + Web Worker + 真实 D1 联调证据（`/tmp/gomate-evidence`，已附任务 #8）：
  - 正常：authorize（未登录）→ `/login` oauth 文案 → 注册/登录成功进入 `/consent?oauth_query=…` → 允许 → `POST /v1/auth/oauth2/consent` 返回 `{redirect:true,url:"gomate-auth://auth/callback?code=…&state=allow-state-2&iss=…"}`；页面进入「正在回到 GoMate…」；
  - 取消：`POST /v1/auth/oauth2/consent` 返回 `{redirect:true,url:"gomate-auth://auth/callback?error=access_denied&error_description=User+denied+access&state=cancel-state-2&iss=…"}`；
  - 过期态：`exp` 过期或缺少 query → 「登录请求已过期」/「请回到 GoMate 重新登录。」/「可以关闭这个标签页了。」/「关闭页面」，无允许/取消按钮，无请求；
  - 异常返回地址：`redirect_uri=https://evil.example/callback` → 「无法继续」+ 说明 + 仅「关闭页面」，未发起 consent POST；
  - 窄屏 375px 与桌面 1280px 同意页截图；登录页、允许后、取消后、过期、异常截图。
- 联调环境说明：本机没有 `.dev.vars`/Cloudflare 凭据改动；本地状态在 `/tmp/gomate-local-state`，仅本地 D1 `gomate-v2-db` 写入测试客户端与测试账号，未触碰 preview/生产资源。

## 4. 本地复现命令

```sh
# keychain nshm
cargo test --manifest-path ext/gomate-native/Cargo.toml

# Web
pnpm --filter @gomate/web run typecheck
pnpm --filter @gomate/web run test
pnpm --filter @gomate/web run build

# 原生宿主（需要 Rust 与 cargo 在 PATH）
pnpm --filter @gomate/desktop run check && pnpm --filter @gomate/desktop run test
pnpm --filter @gomate/mobile run check && pnpm --filter @gomate/mobile run test
```

## 5. 未决/阻塞

- iOS 真机（免费个人 team）与 Android 真机未验证（本机无签名身份/设备/模拟器环境）。
- 桌面（macOS/Windows）真机系统浏览器与 Windows Credential Manager 未做真机验证；Windows 仅 cross `cargo check`。
- `apps/desktop`/`apps/mobile` 的 headless 测试需各自编译 NSH headless runner（本机高负载下各约 8-11 分钟），iOS 未签名打包再编译 release runner（约 6.5 分钟）；CI arm64 macOS job 为完整冷构建，timeout 设为 60 分钟，需观察首次 CI 运行时长；如接近上限，可再按 `CARGO_TARGET_DIR`（NSH 文档说明会沿用）合并缓存或拆分 job。
