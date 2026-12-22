# PR #90（#80 圣诞限定主题：全站积雪压顶）

## 范围与实现位置

- 组件：`packages/app/src/festive.tsx`
  - `SnowCap`：容器顶缘厚积雪，白 `#FFFFFF` 雪体 + `#DCE9F5` 冰蓝底面 + `#BBD8EE` 1.5px 描边，2–4 个圆雪堆 + 1–2 个垂雪舌；`pointerEvents: none`、绝对定位、不改布局高度、静态无监听。
  - `SnowDrift`：贴底/顶缘积雪堆，同一套配色；用于访客首页底缘、树底、圣代线稿地面、外观设置主题卡底缘、窄屏底部导航顶缘。
  - `ChristmasTree`：每层树冠雪帽 + 树底雪堆；`SantaHat`：帽檐与帽尖积雪；`SantaLineArt`：雪堆顶 + 地面雪线。
- 全站框架与页面（`App.tsx` / `GuestHome.tsx` / `warm-ui.tsx`）：
  - 访客首页：宽/窄 topbar 底部雪檐、hero 号外胶囊、城市切换胶囊、抽签牌 `guest-deck`、抽签面板、抽签结果卡、热门地点容器、登录/注册引导卡、页面底缘雪堆。
  - 登录后：`topbar-wide` / `topbar-narrow` 底部雪檐、窄屏 `bottom-nav` 顶部雪堆、窄屏/宽屏非分栏页面容器顶部雪檐；宽屏 `discover` / `places` / `messages` / `notices` 的列表与详情 pane 顶部雪檐；`me` 头部身份卡雪檐；全部 `Dialog` 通过 `dialogSnow()` 共用同一雪檐（城市/确认/分享/标签/资料等）。
  - 登录/注册卡片顶部雪檐；验证页卡片单独雪檐（`festive-snow-cap-verify`）。
  - `BrandMark` / logo 顶部积雪。
- 外观设置：`AppearancePage.tsx` 主题预览卡的雪檐与底缘雪堆，仅在活动窗口内且节日装饰开启时渲染。

全部积雪跟随既有节日装饰开关与活动时间窗；关闭或活动外整棵装饰树消失；`reduced-motion` 仍保留静态积雪，仅关闭飘雪；其他主题不变；没有新增 hover/pointer 监听。

## 截图（宽 1280 + 窄 390，开启/关闭对比）

- 访客首页开启：`01-christmas-guest-390.png`、`01-christmas-guest-1280.png`
- 访客首页关闭：`05-christmas-off-guest-390.png`、`05-christmas-off-guest-1280.png`
- 登录页开启：`09-christmas-login-390.png`、`09-christmas-login-1280.png`
- 登录后发现页开启：`02-christmas-discover-390.png`、`02-christmas-discover-1280.png`
- 登录后发现页关闭：`10-christmas-off-discover-390.png`、`10-christmas-off-discover-1280.png`
- 登录后消息页开启：`08-christmas-messages-390.png`、`08-christmas-messages-1280.png`
- 登录后我的页开启：`03-christmas-me-390.png`、`03-christmas-me-1280.png`
- 外观设置开启：`04-christmas-appearance-390.png`、`04-christmas-appearance-1280.png`
- 外观设置关闭：`06-christmas-off-appearance-390.png`、`06-christmas-off-appearance-1280.png`

截图由 `apps/web/appearance-screenshots.test.tsx` 经 `nsh test --target web` 生成（在 `apps/web` 目录下运行）。

## 自动化验证

- `apps/web/christmas-appearance.test.tsx`：全站三层雪檐/雪堆 testID 存在、开启/关闭与活动边界、`reduced-motion`、布局帧（贴合/略伸出、不改布局、不挡点击）、登录/对话框/外观设置雪檐开关。
- `apps/web/appearance-screenshots.test.tsx`：上述宽窄截图断言与关闭对比。
- 本地检查：`pnpm fmt:check`、`pnpm knip`、`pnpm typecheck`、`pnpm test`（3 tasks 成功）、`pnpm lint`、`pnpm build`，以及 `apps/desktop` / `apps/mobile` 的 `nsh check`。

## 取舍

- 大列表使用容器级单实例雪檐（热门地点容器、消息/公告列表 pane），不给每个列表项挂复杂多节点雪檐。
- 宽屏分栏页雪檐分别挂在列表/详情 pane 顶部；窄屏与非分栏页面统一挂在页面容器顶部，避免逐页复制。
- Dialog 雪檐置于内容顶部内侧（`top: 0`）以兼容不同弹窗内边距与底部抽屉的 `overflow-hidden`，不遮挡标题/按钮。
- 雪帽底座覆盖雪堆下半部，只保留外轮廓与冰蓝底边，避免多个描边胶囊叠加呈线框感。
