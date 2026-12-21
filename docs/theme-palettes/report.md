# GoMate 用户主题完整色板（4 色板 × 浅色/深色，2026-12-21）

交付人：卢曼。用途：GoMate 第二期「用户主题」落地 `packages/app/src/themes.ts` 的完整 token 表。

## 0. 交付物

- `presets.json` / `presets.ts`：4 套主题对象，每套 `{ cssVars: { theme, light, dark } }`，结构与 `packages/app/theme.json` 完全一致，可直接作为 NSH `setTheme()` 入参；Jef 可原样搬进 `themes.ts`。
- `build_palettes.py`：生成 + 校验脚本（可重复运行，默认读取仓库 `packages/app/theme.json`，任何一项校验失败即退出非零）。
- `contrast-report.md`：8 份表 × 30 组对比度的完整数值。

## 1. 硬约束核对

| 约束 | 结果 |
| --- | --- |
| 暖阳·浅色与现行 `packages/app/theme.json`（main `6b6a0e5`）逐值一致 | ✅ 脚本逐键比对 `cssVars.theme`（5 圆角）与 `cssVars.light`（34 键），0 差异；`overlay` 字符串（含空格）也一致 |
| 每份表 34 个颜色键 = 33 个 hex + `overlay` rgba | ✅ 8 份全部对齐 `theme.json` 的键名与顺序 |
| 5 个圆角 token | ✅ 4 套主题、明暗两段共用 `theme` 段：`radius 16px / radius-card 20px / radius-panel 24px / radius-field 12px / radius-chip 999px`，与现状一致 |
| 状态色同模式跨色板不改色相 | ✅ 浅色 6 个状态键（`destructive`、`destructive-foreground`、`pink`、`pink-ink`、`green`、`green-soft`）4 套完全相同；深色同样 6 键 4 套完全相同，仅按深色底提亮（`destructive #FF8A7A`、`green #6FD39A` 等） |
| 对比度 | ✅ 8 份 × 30 组全部达标，见 `contrast-report.md`；最低为深色海盐「主色上文字/主色按下态」5.10:1、浅色樱花「选中描边/强调软底」4.12:1（非文字 3:1 阈值内） |

## 2. 用法（给 Jef）

```ts
import { appearanceThemePresets } from './themes'; // presets.ts 改名 themes.ts 即可

// 用户在「外观」选了某套色板 + 明暗：
setTheme(appearanceThemePresets[themeId]);  // { cssVars: { theme, light, dark } }
setColorScheme(mode);                      // "system" | "light" | "dark"
```

- NSH `setTheme()` 是整包替换：每个预设都带齐 `theme`（圆角）+ `light` + `dark` 三段；不要只传其中一段。
- 节日强制覆盖时同样用 `setTheme(appearanceThemePresets.christmas)`（圣诞主题由第一期 `themes.ts` 落，暖阳=默认）；节后按用户的 `themeId` 切回。
- `cssVars.light` 里值全部是 NSH 已验证可读的格式：hex `#RRGGBB` 与 `rgba(r, g, b, a)`（与现状 `overlay` 同格式）。
- `theme.json` 继续保留为暖阳·浅色的唯一来源：脚本硬校验 presets 的 `warm.light` 必须等于它，改一边不改另一边会报错。等 `themes.ts` 接上后，可把 `theme.json` 的 `light` 段改为由 `themes.ts` 生成或直接删除（由 Steve/Jef 定）。

## 3. 派生规则（其余 7 份怎么来的）

1. **暖阳·浅色不动**；暖阳·深色以报告 §4.4 锚点为底（底 `#1A1612`、卡 `#241E17`、字 `#F5EDE0`、主色仍 `#EAB54B`），主色不换色相、不降饱和，保证品牌连续。
2. **每套色板有 7 个锚点**：纸面底、卡片白、墨色主文字、次级文字、主色、主色上的字、强调软底/强调字。主色来自 §4.4（森林 `#2F6B4E`、海盐 `#1D7A8C`、樱花 `#B9475F`），亮色板上的主色文字一律白色；深色模式主色提亮一档（森林 `#7BC69B`、海盐 `#5FB8C9`、樱花 `#E58CA0`），主色上的字换成同色系最深墨（`#0C1F14` / `#06222A` / `#3A0F1B`），暖阳例外保留深墨 `#241A06`。
3. **命名债务不改名**：`amber-*`、`bg-soft`、`ink-2`、`line-2`、`deck-*` 仍按现有键名逐主题给值——`amber-*` 就是「强调色系」槽位，`amber-soft = muted`、`secondary = bg-soft`、`secondary-foreground = ink-2` 的关系每份表都保持，减少组件分支。
4. **状态色**（`green*` 成功、`destructive*` 危险、`pink*` 空位提醒）不随色板走；深色模式只按可读性提亮/换底：危险 `#FF8A7A` 配深墨 `#2A0B06`，成功 `#6FD39A` 配 `#183A28` 底，空位 `#FFC4B5` 配 `#4B2B24` 底。
5. **深色是独立配色不是反色**：底最暗 → 面板软底 `secondary/bg-soft` 略亮于底 → 卡片 `card/popover` 再亮一档 → 柔和块 `muted/amber-soft` 再亮一档 → 悬停 `accent` 最亮；描边 `border` 比卡片亮约两档，`line-2` 更细腻；遮罩 `overlay` 改为深墨高透明度（0.60）。
6. **装饰性 token**（`border`、`line-2`、`amber-border`、`deck-1/2`、`overlay`）只做区分度检查，不设对比度阈值。

## 4. 八份表

每份表按 `theme.json` 的键顺序列出。圆角对所有主题、明暗统一：`radius 16px`、`radius-card 20px`、`radius-panel 24px`、`radius-field 12px`、`radius-chip 999px`。

### 4.1 暖阳（`warm`）· 浅色

| token | 值 |
| --- | --- |
| `background` | `#FBF4E5` |
| `foreground` | `#211B13` |
| `card` | `#FFFDF8` |
| `card-foreground` | `#211B13` |
| `popover` | `#FFFDF8` |
| `popover-foreground` | `#211B13` |
| `primary` | `#EAB54B` |
| `primary-foreground` | `#241A06` |
| `secondary` | `#FDF8EE` |
| `secondary-foreground` | `#4A4033` |
| `muted` | `#F8EBCF` |
| `muted-foreground` | `#6F6455` |
| `accent` | `#F3E6C8` |
| `accent-foreground` | `#211B13` |
| `destructive` | `#A8331F` |
| `destructive-foreground` | `#FFFDF8` |
| `border` | `#E9DDC7` |
| `input` | `#9E8A63` |
| `ring` | `#A8720F` |
| `amber-deep` | `#D69C2A` |
| `amber-line` | `#B07A18` |
| `amber-soft` | `#F8EBCF` |
| `amber-border` | `#EFD9A8` |
| `amber-ink` | `#5C4210` |
| `bg-soft` | `#FDF8EE` |
| `ink-2` | `#4A4033` |
| `line-2` | `#F0E6D2` |
| `pink` | `#F6CFC4` |
| `pink-ink` | `#8A2B1E` |
| `green` | `#2F6B4F` |
| `green-soft` | `#DCEADF` |
| `deck-1` | `#EFE1C4` |
| `deck-2` | `#E9D9B6` |
| `overlay` | `rgba(33, 27, 19, 0.45)` |

### 4.2 暖阳（`warm`）· 深色

| token | 值 |
| --- | --- |
| `background` | `#1A1612` |
| `foreground` | `#F5EDE0` |
| `card` | `#241E17` |
| `card-foreground` | `#F5EDE0` |
| `popover` | `#241E17` |
| `popover-foreground` | `#F5EDE0` |
| `primary` | `#EAB54B` |
| `primary-foreground` | `#241A06` |
| `secondary` | `#211B15` |
| `secondary-foreground` | `#D8CCB8` |
| `muted` | `#2E2419` |
| `muted-foreground` | `#B5A791` |
| `accent` | `#362A1D` |
| `accent-foreground` | `#F5EDE0` |
| `destructive` | `#FF8A7A` |
| `destructive-foreground` | `#2A0B06` |
| `border` | `#3D3126` |
| `input` | `#8D7E68` |
| `ring` | `#EAB54B` |
| `amber-deep` | `#C9952E` |
| `amber-line` | `#EAB54B` |
| `amber-soft` | `#2E2419` |
| `amber-border` | `#5C4626` |
| `amber-ink` | `#F2C766` |
| `bg-soft` | `#211B15` |
| `ink-2` | `#D8CCB8` |
| `line-2` | `#2E251C` |
| `pink` | `#4B2B24` |
| `pink-ink` | `#FFC4B5` |
| `green` | `#6FD39A` |
| `green-soft` | `#183A28` |
| `deck-1` | `#382C1E` |
| `deck-2` | `#433424` |
| `overlay` | `rgba(8, 6, 4, 0.60)` |

### 4.3 森林（`forest`）· 浅色

| token | 值 |
| --- | --- |
| `background` | `#F3F6EE` |
| `foreground` | `#1B2A20` |
| `card` | `#FFFFFF` |
| `card-foreground` | `#1B2A20` |
| `popover` | `#FFFFFF` |
| `popover-foreground` | `#1B2A20` |
| `primary` | `#2F6B4E` |
| `primary-foreground` | `#FFFFFF` |
| `secondary` | `#F8FAF5` |
| `secondary-foreground` | `#3A4B40` |
| `muted` | `#E3F0DF` |
| `muted-foreground` | `#55675A` |
| `accent` | `#D9E8D4` |
| `accent-foreground` | `#1B2A20` |
| `destructive` | `#A8331F` |
| `destructive-foreground` | `#FFFDF8` |
| `border` | `#DCE5D5` |
| `input` | `#7F9384` |
| `ring` | `#2F6B4E` |
| `amber-deep` | `#24543C` |
| `amber-line` | `#2F6B4E` |
| `amber-soft` | `#E3F0DF` |
| `amber-border` | `#C6DAC0` |
| `amber-ink` | `#24543C` |
| `bg-soft` | `#F8FAF5` |
| `ink-2` | `#3A4B40` |
| `line-2` | `#E7EEE2` |
| `pink` | `#F6CFC4` |
| `pink-ink` | `#8A2B1E` |
| `green` | `#2F6B4F` |
| `green-soft` | `#DCEADF` |
| `deck-1` | `#D9E7D3` |
| `deck-2` | `#CDDFC6` |
| `overlay` | `rgba(27, 42, 32, 0.45)` |

### 4.4 森林（`forest`）· 深色

| token | 值 |
| --- | --- |
| `background` | `#101710` |
| `foreground` | `#EAF1E8` |
| `card` | `#162116` |
| `card-foreground` | `#EAF1E8` |
| `popover` | `#162116` |
| `popover-foreground` | `#EAF1E8` |
| `primary` | `#7BC69B` |
| `primary-foreground` | `#0C1F14` |
| `secondary` | `#131C14` |
| `secondary-foreground` | `#CFDDD2` |
| `muted` | `#1E2F23` |
| `muted-foreground` | `#9FB3A5` |
| `accent` | `#253A2C` |
| `accent-foreground` | `#EAF1E8` |
| `destructive` | `#FF8A7A` |
| `destructive-foreground` | `#2A0B06` |
| `border` | `#2C4133` |
| `input` | `#6E8677` |
| `ring` | `#7BC69B` |
| `amber-deep` | `#5FAF80` |
| `amber-line` | `#7BC69B` |
| `amber-soft` | `#1E2F23` |
| `amber-border` | `#33513E` |
| `amber-ink` | `#8FD6AC` |
| `bg-soft` | `#131C14` |
| `ink-2` | `#CFDDD2` |
| `line-2` | `#213227` |
| `pink` | `#4B2B24` |
| `pink-ink` | `#FFC4B5` |
| `green` | `#6FD39A` |
| `green-soft` | `#183A28` |
| `deck-1` | `#1F2F23` |
| `deck-2` | `#28392C` |
| `overlay` | `rgba(4, 10, 6, 0.60)` |

### 4.5 海盐（`sea`）· 浅色

| token | 值 |
| --- | --- |
| `background` | `#F1F7F8` |
| `foreground` | `#12242B` |
| `card` | `#FFFFFF` |
| `card-foreground` | `#12242B` |
| `popover` | `#FFFFFF` |
| `popover-foreground` | `#12242B` |
| `primary` | `#1D7A8C` |
| `primary-foreground` | `#FFFFFF` |
| `secondary` | `#F7FBFB` |
| `secondary-foreground` | `#33484F` |
| `muted` | `#D6ECF0` |
| `muted-foreground` | `#4C6570` |
| `accent` | `#CBE5EA` |
| `accent-foreground` | `#12242B` |
| `destructive` | `#A8331F` |
| `destructive-foreground` | `#FFFDF8` |
| `border` | `#D5E5E8` |
| `input` | `#78909A` |
| `ring` | `#1D7A8C` |
| `amber-deep` | `#0F5566` |
| `amber-line` | `#1D7A8C` |
| `amber-soft` | `#D6ECF0` |
| `amber-border` | `#B9DDE4` |
| `amber-ink` | `#0F5566` |
| `bg-soft` | `#F7FBFB` |
| `ink-2` | `#33484F` |
| `line-2` | `#E3EFF1` |
| `pink` | `#F6CFC4` |
| `pink-ink` | `#8A2B1E` |
| `green` | `#2F6B4F` |
| `green-soft` | `#DCEADF` |
| `deck-1` | `#D2E8EC` |
| `deck-2` | `#C4DEE4` |
| `overlay` | `rgba(18, 36, 43, 0.45)` |

### 4.6 海盐（`sea`）· 深色

| token | 值 |
| --- | --- |
| `background` | `#0D1719` |
| `foreground` | `#E6F0F2` |
| `card` | `#132225` |
| `card-foreground` | `#E6F0F2` |
| `popover` | `#132225` |
| `popover-foreground` | `#E6F0F2` |
| `primary` | `#5FB8C9` |
| `primary-foreground` | `#06222A` |
| `secondary` | `#101D20` |
| `secondary-foreground` | `#C6D9DD` |
| `muted` | `#193034` |
| `muted-foreground` | `#93AEB4` |
| `accent` | `#1F3D43` |
| `accent-foreground` | `#E6F0F2` |
| `destructive` | `#FF8A7A` |
| `destructive-foreground` | `#2A0B06` |
| `border` | `#274046` |
| `input` | `#648087` |
| `ring` | `#5FB8C9` |
| `amber-deep` | `#479AAB` |
| `amber-line` | `#5FB8C9` |
| `amber-soft` | `#193034` |
| `amber-border` | `#2E525A` |
| `amber-ink` | `#86CFDD` |
| `bg-soft` | `#101D20` |
| `ink-2` | `#C6D9DD` |
| `line-2` | `#1C3035` |
| `pink` | `#4B2B24` |
| `pink-ink` | `#FFC4B5` |
| `green` | `#6FD39A` |
| `green-soft` | `#183A28` |
| `deck-1` | `#1B3237` |
| `deck-2` | `#234046` |
| `overlay` | `rgba(4, 12, 14, 0.60)` |

### 4.7 樱花（`sakura`）· 浅色

| token | 值 |
| --- | --- |
| `background` | `#FDF5F3` |
| `foreground` | `#2A1B20` |
| `card` | `#FFFFFF` |
| `card-foreground` | `#2A1B20` |
| `popover` | `#FFFFFF` |
| `popover-foreground` | `#2A1B20` |
| `primary` | `#B9475F` |
| `primary-foreground` | `#FFFFFF` |
| `secondary` | `#FFFBF9` |
| `secondary-foreground` | `#4A343A` |
| `muted` | `#FBE1E7` |
| `muted-foreground` | `#77585F` |
| `accent` | `#F7D2DB` |
| `accent-foreground` | `#2A1B20` |
| `destructive` | `#A8331F` |
| `destructive-foreground` | `#FFFDF8` |
| `border` | `#F1DDE0` |
| `input` | `#A4848B` |
| `ring` | `#B9475F` |
| `amber-deep` | `#8A2B43` |
| `amber-line` | `#B9475F` |
| `amber-soft` | `#FBE1E7` |
| `amber-border` | `#F3C9D2` |
| `amber-ink` | `#8A2B43` |
| `bg-soft` | `#FFFBF9` |
| `ink-2` | `#4A343A` |
| `line-2` | `#F5E7E9` |
| `pink` | `#F6CFC4` |
| `pink-ink` | `#8A2B1E` |
| `green` | `#2F6B4F` |
| `green-soft` | `#DCEADF` |
| `deck-1` | `#F4D2D8` |
| `deck-2` | `#EFC4CD` |
| `overlay` | `rgba(42, 27, 32, 0.45)` |

### 4.8 樱花（`sakura`）· 深色

| token | 值 |
| --- | --- |
| `background` | `#1A1114` |
| `foreground` | `#F5E9EC` |
| `card` | `#251A1E` |
| `card-foreground` | `#F5E9EC` |
| `popover` | `#251A1E` |
| `popover-foreground` | `#F5E9EC` |
| `primary` | `#E58CA0` |
| `primary-foreground` | `#3A0F1B` |
| `secondary` | `#201519` |
| `secondary-foreground` | `#E0C9CF` |
| `muted` | `#352329` |
| `muted-foreground` | `#B79CA3` |
| `accent` | `#402A31` |
| `accent-foreground` | `#F5E9EC` |
| `destructive` | `#FF8A7A` |
| `destructive-foreground` | `#2A0B06` |
| `border` | `#4A3239` |
| `input` | `#8E6F76` |
| `ring` | `#E58CA0` |
| `amber-deep` | `#CC7186` |
| `amber-line` | `#E58CA0` |
| `amber-soft` | `#352329` |
| `amber-border` | `#5E3A44` |
| `amber-ink` | `#F2A8B8` |
| `bg-soft` | `#201519` |
| `ink-2` | `#E0C9CF` |
| `line-2` | `#38252B` |
| `pink` | `#4B2B24` |
| `pink-ink` | `#FFC4B5` |
| `green` | `#6FD39A` |
| `green-soft` | `#183A28` |
| `deck-1` | `#322025` |
| `deck-2` | `#3E292F` |
| `overlay` | `rgba(14, 6, 9, 0.60)` |

## 5. 关键角色对照（快速查）

| 主题·模式 | 底 / 卡片 | 主文字 / 辅助字 | 主色 / 其上字 | 主色按下 / 选中描边 | 强调软底 / 强调字 | 焦点环 / 输入描边 |
| --- | --- | --- | --- | --- | --- | --- |
| 暖阳·浅 | `#FBF4E5` / `#FFFDF8` | `#211B13` / `#6F6455` | `#EAB54B` / `#241A06` | `#D69C2A` / `#B07A18` | `#F8EBCF` / `#5C4210` | `#A8720F` / `#9E8A63` |
| 暖阳·深 | `#1A1612` / `#241E17` | `#F5EDE0` / `#B5A791` | `#EAB54B` / `#241A06` | `#C9952E` / `#EAB54B` | `#2E2419` / `#F2C766` | `#EAB54B` / `#8D7E68` |
| 森林·浅 | `#F3F6EE` / `#FFFFFF` | `#1B2A20` / `#55675A` | `#2F6B4E` / `#FFFFFF` | `#24543C` / `#2F6B4E` | `#E3F0DF` / `#24543C` | `#2F6B4E` / `#7F9384` |
| 森林·深 | `#101710` / `#162116` | `#EAF1E8` / `#9FB3A5` | `#7BC69B` / `#0C1F14` | `#5FAF80` / `#7BC69B` | `#1E2F23` / `#8FD6AC` | `#7BC69B` / `#6E8677` |
| 海盐·浅 | `#F1F7F8` / `#FFFFFF` | `#12242B` / `#4C6570` | `#1D7A8C` / `#FFFFFF` | `#0F5566` / `#1D7A8C` | `#D6ECF0` / `#0F5566` | `#1D7A8C` / `#78909A` |
| 海盐·深 | `#0D1719` / `#132225` | `#E6F0F2` / `#93AEB4` | `#5FB8C9` / `#06222A` | `#479AAB` / `#5FB8C9` | `#193034` / `#86CFDD` | `#5FB8C9` / `#648087` |
| 樱花·浅 | `#FDF5F3` / `#FFFFFF` | `#2A1B20` / `#77585F` | `#B9475F` / `#FFFFFF` | `#8A2B43` / `#B9475F` | `#FBE1E7` / `#8A2B43` | `#B9475F` / `#A4848B` |
| 樱花·深 | `#1A1114` / `#251A1E` | `#F5E9EC` / `#B79CA3` | `#E58CA0` / `#3A0F1B` | `#CC7186` / `#E58CA0` | `#352329` / `#F2A8B8` | `#E58CA0` / `#8E6F76` |

状态色（浅色 4 套相同）：`destructive #A8331F`（其上 `#FFFDF8`）、`green #2F6B4F` / `green-soft #DCEADF`、`pink #F6CFC4` / `pink-ink #8A2B1E`。
状态色（深色 4 套相同）：`destructive #FF8A7A`（其上 `#2A0B06`）、`green #6FD39A` / `green-soft #183A28`、`pink #4B2B24` / `pink-ink #FFC4B5`。

## 6. 第二期提醒（不在本表范围）

- Web 三处写死浅色（`apps/web/nsh.json` 的 `"appearance": "light"`、`apps/web/scripts/build.mjs` 的 `color-scheme=light` 与单一 `theme-color`、`apps/web/warm-theme.test.ts` 的断言）要一起改，否则网页端深色不生效；`theme-color` 需要按明暗输出两条 `media`。
- 游客首页的 `GUEST_COLORS`、`GuestHome.tsx` 字面色、`warm-ui.tsx` 两处要改成读 token，否则游客页停留在暖阳。
- 状态色若用于 `text-destructive` 等文字场景，深色已按卡片底校验 ≥4.5:1；但组件里不要再拿 `primary` 当文字色（沿用现行规则：链接用 `amber-ink`）。

## 7. 复现

```bash
# in the gomate-v2 repo root; reads packages/app/theme.json by default
python3 -I docs/theme-palettes/build_palettes.py
```
