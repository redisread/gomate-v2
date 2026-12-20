# @gomate/mobile

NSH 手机宿主与平台 adapter（iOS / Android）：App 内邮箱+密码登录与注册（keychain 存 refresh token、access token 只在内存）、Universal Links / App Links、平台安全存储（keychain / Keystore，自建 nshm 或宿主 adapter）、前后台恢复。共享界面来自 `packages/app`，本包只放平台相关部分。

iOS Simulator 双模式截图测试与操作手册见 `.agents/skills/gomate-ios-simulator/SKILL.md`。
