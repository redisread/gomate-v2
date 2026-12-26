# @gomate/desktop

NSH 桌面宿主与平台 adapter（macOS / Windows）：平台安全存储、外部链接、窗口与键盘。共享界面来自 `packages/app`，本包只放平台相关部分。

桌面端当前使用应用内邮箱/密码登录与注册，不再依赖系统浏览器登录回跳或 OAuth consent 页面。OAuth token 的刷新与撤销仍由原生宿主直接调用 API。

桌面 CI 与发布目前暂停，因此桌面包的 `nsh check` / `nsh test` 不在常规 CI 门禁中。需要恢复桌面交付时，再单独启用对应的 native job、签名与发布流程。

Phase 0 由原生宿主与登录 spike（#8）补齐。
