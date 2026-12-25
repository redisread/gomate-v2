# @gomate/app

`@gomate/app` 是 GoMate 的 NSH TSX 共享界面与业务流程包，由 Web、桌面端和移动端宿主复用。它只依赖 `@gomate/api-client`，不依赖任何 `apps/*` 源码、D1 类型或 Cloudflare bindings。

## 当前结构

- `src/App.tsx` 组合应用生命周期、路由、页面状态和宿主能力，普通 Web 登录/注册、`?next=` 回跳、邮箱验证与密码重置均在此装配。
- `src/screens/` 保存按页面和平台相关性拆分的共享屏幕与 UI 原语。
- `src/api.ts` 封装 API 用例请求，认证错误和原生 bearer 刷新由运行时边界处理。
- `src/native-auth.ts`、`src/native.tsx` 提供移动端和桌面端的应用内登录、注册、刷新与登出流程。
- `src/local-store/` 保留 Web、桌面端和移动端共用的本地存储、outbox 与同步抽象及契约测试。
- `src/local-lifecycle.ts` 负责本地缓存、离线队列和前后台生命周期协调。
- `src/routes.ts` 负责应用内路由解析与生成，登录回跳仅接受站内相对路径。
- `src/poster*.ts` 负责分享海报模型、预览、导出适配与渲染。
- `src/appearance*.ts`、`src/themes.ts`、`src/festive.tsx` 负责外观主题和节日装饰。

## 平台边界

Web、桌面端和移动端宿主分别提供网络地址、运行时认证、存储和海报导出能力。共享包通过明确的宿主参数和 `@gomate/api-client` 调用业务 API，业务事实由后端裁决。

原生端当前使用应用内邮箱密码接口 `/v1/auth/native/sign-in` 与 `/v1/auth/native/sign-up`。旧的浏览器 OAuth `/login?oauth_query` 与 `/consent` 前端链路已下线，OAuth token 刷新与撤销仍由原生运行时直接调用 API。

## 出口

`package.json` 只导出宿主和测试需要的共享入口，包括 `routes`、`api-client` 相关业务类型、认证运行时、主题、外观、本地存储、生命周期、海报和常用 UI 模块。内部页面实现通过 `src/` 相对路径组织，不作为公共子路径暴露。

改动共享界面时，请同时运行对应的 Web / Mobile 检查和测试，并遵守根目录 [AGENTS.md](../../AGENTS.md) 的依赖方向、契约先行与测试约定。
