# @gomate/app

NSH TSX 共享界面与用户流程，Web / 桌面 / 手机共用一套，不依赖 `apps/*`。

规划目录：`src/discovery`、`src/activities`、`src/messaging`、`src/notices`、`src/shell`。只通过 `@gomate/api-client` 的用例接口取数据；平台差异集中在 `shell` 的平台能力接口，由各宿主 adapter 实现。

Phase 0/1 随契约与 Web 薄切片补齐。
