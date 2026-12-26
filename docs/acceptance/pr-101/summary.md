# PR #101（#88 圣诞飘雪改为六出雪花晶体 + 大小错落）

## 范围与实现位置

- `packages/app/src/appearance/festive.tsx`
  - `SnowParticle` 增加确定性 `crystal`（`dendrite` / `star` / `hex`，按 `id % 3` 循环）与带符号 `spin`（180–360°，按 id 交替方向与速度档位）。
  - `SNOW_PARTICLES` / `snowParticlesFor`：保持 heavy 40 / light 24；heavy 为 4 大（18–24px，10%）+ 14 中（10–14px，35%）+ 22 小（5–8px，55%），light 前 24 条包含 2 大 + 9 中 + 13 小及全部三种晶型，横向覆盖全宽。
  - `SnowflakeShape` / `snowflakeBars`：沿用现有图标体系的圆角线条 `View` 绘制六出雪花——6 条主轴、每臂 1–2 对短分枝（圆润线帽）；`dendrite` 两对分枝、`star` 一对较尖长分枝、`hex` 中央增加六边形晶环；纯白 `#FFFFFF`，无圆形/圆点粒子。
  - `snowKeyframes` / `SnowLayer`：每片雪花 6–10s 下落，保留 S 形左右摆动（±20–40）、首尾淡入淡出，新增自身慢速旋转（180–360°）；30fps，只动画 transform/opacity；全屏层仍 `pointerEvents: none`、`overflow: hidden`、`zIndex: 40`，不参与布局；`reduced-motion` 仍不渲染动画雪层。
- `packages/app/src/appearance/appearance-snow.ts`
  - 雪花投影改为柔和冷灰蓝 `drop-shadow(0 1px 3px rgba(120, 150, 180, 0.28))`；尺寸常量更新为 5–24px 并补充三档边界常量。
- 静态雪帽/雪堆（#80）、其它主题与装饰总开关均未改动。

## 截图与验收（#86 策略）

按 #86 验收截图策略，仓库最多保留 2 张关键图：

- `01-christmas-light-home-1280.png`：宽 1280 亮色访客首页，验证纯白雪花在雪白/白卡背景上有柔和投影且可见。
- `01-christmas-dark-home-390.png`：窄 390 暗色访客首页，最清晰展示六出带枝晶型、三种晶型与大小错落。

完整宽窄/明暗截图（home / discover / detail / login）由 `apps/web/tests/christmas-palette-screenshots.test.tsx` 经 `cd apps/web && nsh test --target web tests/christmas-palette-screenshots.test.tsx` 在本地 `apps/web/.nsh/web-screenshots/`（gitignored）生成。

线上验收要点自查：

- 雪花成形：六条主轴 + 每臂分枝，另有中心六边形 `hex` 晶型；不再有圆形粒子。
- 同屏大小明显不一：同屏包含 18–24 / 10–14 / 5–8px 三档与三种晶型。
- 纯白可见：`#FFFFFF` 填充 + 冷灰蓝 drop-shadow；亮色/暗色截图均可见。
- 不拦点击：动画层与雪花均 `pointerEvents: none`；既有交互测试通过。
- 无布局位移：动画层绝对定位覆盖，不在文档流中；`pointerEvents`、`overflow`、`zIndex` 保持原约定。

## 自动化验证

- `cd apps/web && nsh test tests/christmas-appearance.test.tsx`：15/15 通过（含雪花元素/三种晶型/三档尺寸/40 与 24 数量/纯白/阴影/旋转关键帧/S 形路径/降级动画/静态雪帽/开关与活动边界）。
- `cd apps/web && nsh test --target web tests/christmas-palette-screenshots.test.tsx`：2/2 通过，生成 390/1280 明暗截图。
- 本地全量检查：`pnpm fmt:check`、`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build`、`pnpm knip`、`pnpm openapi:check`、`apps/desktop` 与 `apps/mobile` 的 `nsh check` 均通过。
