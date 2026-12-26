# PR #81 验收证据：圣诞限定主题色板优化（#77）

- 渲染方式：本地 `nsh test --target web` / `nsh` 截图，`apps/web/tests/christmas-palette-screenshots.test.tsx`（固定圣诞活动时间 `FESTIVE_TIME`，390×844 与 1280×900）。
- 浅色为雪白底红主色，深色为雪夜底红主色；雪花重雪 18 片、`#FFFFFF` 雪花与 `#BBD8EE` 描边/冰蓝辉光；登录页与首页均使用显式 `gm:appearance` 深浅模式。
- `00-before-*` 为改动前 `origin/main` 渲染的旧圣诞色板首页/发现页对比图。

## 截图

> 截图文件已按 #86 策略从工作树移除，可在 git 历史中查看或重新运行 `apps/web/tests/christmas-palette-screenshots.test.tsx` 生成；以下保留当时的验收记录。

### 改动后（圣诞浅色 / 深色）

- `01-christmas-light-home-390.png` / `01-christmas-light-home-1280.png`
- `01-christmas-dark-home-390.png` / `01-christmas-dark-home-1280.png`
- `02-christmas-light-discover-390.png` / `02-christmas-light-discover-1280.png`
- `02-christmas-dark-discover-390.png` / `02-christmas-dark-discover-1280.png`
- `03-christmas-light-detail-390.png` / `03-christmas-light-detail-1280.png`
- `03-christmas-dark-detail-390.png` / `03-christmas-dark-detail-1280.png`
- `04-christmas-light-login-390.png` / `04-christmas-light-login-1280.png`
- `04-christmas-dark-login-390.png` / `04-christmas-dark-login-1280.png`
- `01-christmas-guest-390.png` / `01-christmas-guest-1280.png`
- `02-christmas-discover-390.png` / `02-christmas-discover-1280.png`

### 其他四个主题（不改色板）

- `05-theme-warm-home-390.png` / `05-theme-warm-home-1280.png`
- `05-theme-forest-home-390.png` / `05-theme-forest-home-1280.png`
- `05-theme-sakura-home-390.png` / `05-theme-sakura-home-1280.png`
- `05-theme-sea-home-390.png` / `05-theme-sea-home-1280.png`

### 改动前对比

- `00-before-christmas-guest-390.png` / `00-before-christmas-guest-1280.png`
- `00-before-christmas-discover-390.png` / `00-before-christmas-discover-1280.png`

## 自动断言

- 圣诞浅色/深色各 34 个 token 逐项断言通过。
- 30 组对比度在浅色与深色下全部通过。
- 重雪 18 片、雪花尺寸 ≥ 3px、雪花 `#FFFFFF` / 描边 `#BBD8EE` / 边框 1.5 / 辉光断言通过。
- warm / forest / sakura / sea 主题首页截图与投影断言通过。
