# GoMate 主题色板对比度校验（WCAG 2.x）

阈值：正文/强调文字 4.5:1（主文字、次级正文取 AAA 7:1 留余量）；非文字 UI（焦点环、输入描边、选中描边）3:1。

由 `build_palettes.py` 生成，全部通过；共 240 项。


| 主题 | 模式 | 前景 → 背景 | 对比度 | 阈值 | 结果 | 用途 |
| --- | --- | --- | ---: | ---: | --- | --- |
| 暖阳 `warm` | 浅色 | `foreground` → `background` | 15.58:1 | 7.0 | 通过 | 主文字/页面底 AAA |
| 暖阳 `warm` | 浅色 | `foreground` → `card` | 16.78:1 | 7.0 | 通过 | 主文字/卡片 AAA |
| 暖阳 `warm` | 浅色 | `card-foreground` → `card` | 16.78:1 | 7.0 | 通过 | 卡片文字/卡片 AAA |
| 暖阳 `warm` | 浅色 | `popover-foreground` → `popover` | 16.78:1 | 7.0 | 通过 | 弹层文字/弹层 AAA |
| 暖阳 `warm` | 浅色 | `ink-2` → `background` | 9.25:1 | 7.0 | 通过 | 次级正文/页面底 AAA |
| 暖阳 `warm` | 浅色 | `ink-2` → `card` | 9.97:1 | 7.0 | 通过 | 次级正文/卡片 AAA |
| 暖阳 `warm` | 浅色 | `secondary-foreground` → `secondary` | 9.57:1 | 7.0 | 通过 | 面板次级字/面板底 AAA |
| 暖阳 `warm` | 浅色 | `muted-foreground` → `background` | 5.28:1 | 4.5 | 通过 | 辅助字/页面底 AA |
| 暖阳 `warm` | 浅色 | `muted-foreground` → `card` | 5.69:1 | 4.5 | 通过 | 辅助字/卡片 AA |
| 暖阳 `warm` | 浅色 | `muted-foreground` → `muted` | 4.90:1 | 4.5 | 通过 | 辅助字/柔和块 AA |
| 暖阳 `warm` | 浅色 | `accent-foreground` → `accent` | 13.78:1 | 4.5 | 通过 | 高亮行文字/高亮底 |
| 暖阳 `warm` | 浅色 | `primary-foreground` → `primary` | 9.15:1 | 4.5 | 通过 | 主色上文字/主色 |
| 暖阳 `warm` | 浅色 | `primary-foreground` → `amber-deep` | 7.06:1 | 4.5 | 通过 | 主色上文字/主色按下态 |
| 暖阳 `warm` | 浅色 | `amber-ink` → `background` | 8.55:1 | 4.5 | 通过 | 链接强调字/页面底 |
| 暖阳 `warm` | 浅色 | `amber-ink` → `card` | 9.21:1 | 4.5 | 通过 | 链接强调字/卡片 |
| 暖阳 `warm` | 浅色 | `amber-ink` → `amber-soft` | 7.93:1 | 4.5 | 通过 | 链接强调字/强调软底 |
| 暖阳 `warm` | 浅色 | `destructive` → `background` | 6.07:1 | 4.5 | 通过 | 错误文字/页面底 |
| 暖阳 `warm` | 浅色 | `destructive` → `card` | 6.54:1 | 4.5 | 通过 | 错误文字/卡片 |
| 暖阳 `warm` | 浅色 | `destructive-foreground` → `destructive` | 6.54:1 | 4.5 | 通过 | 危险底上文字/危险底 |
| 暖阳 `warm` | 浅色 | `pink-ink` → `pink` | 5.99:1 | 4.5 | 通过 | 空位文字/空位软底 |
| 暖阳 `warm` | 浅色 | `green` → `green-soft` | 5.06:1 | 4.5 | 通过 | 成功文字/成功软底 |
| 暖阳 `warm` | 浅色 | `green` → `background` | 5.75:1 | 4.5 | 通过 | 成功文字/页面底 |
| 暖阳 `warm` | 浅色 | `green` → `card` | 6.19:1 | 4.5 | 通过 | 成功文字/卡片 |
| 暖阳 `warm` | 浅色 | `ring` → `background` | 3.78:1 | 3.0 | 通过 | 焦点环/页面底 |
| 暖阳 `warm` | 浅色 | `ring` → `card` | 4.07:1 | 3.0 | 通过 | 焦点环/卡片 |
| 暖阳 `warm` | 浅色 | `ring` → `amber-soft` | 3.50:1 | 3.0 | 通过 | 焦点环/强调软底 |
| 暖阳 `warm` | 浅色 | `input` → `background` | 3.06:1 | 3.0 | 通过 | 输入描边/页面底 |
| 暖阳 `warm` | 浅色 | `input` → `card` | 3.29:1 | 3.0 | 通过 | 输入描边/卡片 |
| 暖阳 `warm` | 浅色 | `amber-line` → `card` | 3.66:1 | 3.0 | 通过 | 选中描边/卡片 |
| 暖阳 `warm` | 浅色 | `amber-line` → `amber-soft` | 3.15:1 | 3.0 | 通过 | 选中描边/强调软底 |
| 森林 `forest` | 浅色 | `foreground` → `background` | 13.75:1 | 7.0 | 通过 | 主文字/页面底 AAA |
| 森林 `forest` | 浅色 | `foreground` → `card` | 15.01:1 | 7.0 | 通过 | 主文字/卡片 AAA |
| 森林 `forest` | 浅色 | `card-foreground` → `card` | 15.01:1 | 7.0 | 通过 | 卡片文字/卡片 AAA |
| 森林 `forest` | 浅色 | `popover-foreground` → `popover` | 15.01:1 | 7.0 | 通过 | 弹层文字/弹层 AAA |
| 森林 `forest` | 浅色 | `ink-2` → `background` | 8.51:1 | 7.0 | 通过 | 次级正文/页面底 AAA |
| 森林 `forest` | 浅色 | `ink-2` → `card` | 9.29:1 | 7.0 | 通过 | 次级正文/卡片 AAA |
| 森林 `forest` | 浅色 | `secondary-foreground` → `secondary` | 8.84:1 | 7.0 | 通过 | 面板次级字/面板底 AAA |
| 森林 `forest` | 浅色 | `muted-foreground` → `background` | 5.53:1 | 4.5 | 通过 | 辅助字/页面底 AA |
| 森林 `forest` | 浅色 | `muted-foreground` → `card` | 6.04:1 | 4.5 | 通过 | 辅助字/卡片 AA |
| 森林 `forest` | 浅色 | `muted-foreground` → `muted` | 5.12:1 | 4.5 | 通过 | 辅助字/柔和块 AA |
| 森林 `forest` | 浅色 | `accent-foreground` → `accent` | 11.76:1 | 4.5 | 通过 | 高亮行文字/高亮底 |
| 森林 `forest` | 浅色 | `primary-foreground` → `primary` | 6.30:1 | 4.5 | 通过 | 主色上文字/主色 |
| 森林 `forest` | 浅色 | `primary-foreground` → `amber-deep` | 8.72:1 | 4.5 | 通过 | 主色上文字/主色按下态 |
| 森林 `forest` | 浅色 | `amber-ink` → `background` | 7.98:1 | 4.5 | 通过 | 链接强调字/页面底 |
| 森林 `forest` | 浅色 | `amber-ink` → `card` | 8.72:1 | 4.5 | 通过 | 链接强调字/卡片 |
| 森林 `forest` | 浅色 | `amber-ink` → `amber-soft` | 7.39:1 | 4.5 | 通过 | 链接强调字/强调软底 |
| 森林 `forest` | 浅色 | `destructive` → `background` | 6.09:1 | 4.5 | 通过 | 错误文字/页面底 |
| 森林 `forest` | 浅色 | `destructive` → `card` | 6.65:1 | 4.5 | 通过 | 错误文字/卡片 |
| 森林 `forest` | 浅色 | `destructive-foreground` → `destructive` | 6.54:1 | 4.5 | 通过 | 危险底上文字/危险底 |
| 森林 `forest` | 浅色 | `pink-ink` → `pink` | 5.99:1 | 4.5 | 通过 | 空位文字/空位软底 |
| 森林 `forest` | 浅色 | `green` → `green-soft` | 5.06:1 | 4.5 | 通过 | 成功文字/成功软底 |
| 森林 `forest` | 浅色 | `green` → `background` | 5.76:1 | 4.5 | 通过 | 成功文字/页面底 |
| 森林 `forest` | 浅色 | `green` → `card` | 6.29:1 | 4.5 | 通过 | 成功文字/卡片 |
| 森林 `forest` | 浅色 | `ring` → `background` | 5.77:1 | 3.0 | 通过 | 焦点环/页面底 |
| 森林 `forest` | 浅色 | `ring` → `card` | 6.30:1 | 3.0 | 通过 | 焦点环/卡片 |
| 森林 `forest` | 浅色 | `ring` → `amber-soft` | 5.34:1 | 3.0 | 通过 | 焦点环/强调软底 |
| 森林 `forest` | 浅色 | `input` → `background` | 3.00:1 | 3.0 | 通过 | 输入描边/页面底 |
| 森林 `forest` | 浅色 | `input` → `card` | 3.28:1 | 3.0 | 通过 | 输入描边/卡片 |
| 森林 `forest` | 浅色 | `amber-line` → `card` | 6.30:1 | 3.0 | 通过 | 选中描边/卡片 |
| 森林 `forest` | 浅色 | `amber-line` → `amber-soft` | 5.34:1 | 3.0 | 通过 | 选中描边/强调软底 |
| 海盐 `sea` | 浅色 | `foreground` → `background` | 14.78:1 | 7.0 | 通过 | 主文字/页面底 AAA |
| 海盐 `sea` | 浅色 | `foreground` → `card` | 15.99:1 | 7.0 | 通过 | 主文字/卡片 AAA |
| 海盐 `sea` | 浅色 | `card-foreground` → `card` | 15.99:1 | 7.0 | 通过 | 卡片文字/卡片 AAA |
| 海盐 `sea` | 浅色 | `popover-foreground` → `popover` | 15.99:1 | 7.0 | 通过 | 弹层文字/弹层 AAA |
| 海盐 `sea` | 浅色 | `ink-2` → `background` | 8.90:1 | 7.0 | 通过 | 次级正文/页面底 AAA |
| 海盐 `sea` | 浅色 | `ink-2` → `card` | 9.63:1 | 7.0 | 通过 | 次级正文/卡片 AAA |
| 海盐 `sea` | 浅色 | `secondary-foreground` → `secondary` | 9.24:1 | 7.0 | 通过 | 面板次级字/面板底 AAA |
| 海盐 `sea` | 浅色 | `muted-foreground` → `background` | 5.70:1 | 4.5 | 通过 | 辅助字/页面底 AA |
| 海盐 `sea` | 浅色 | `muted-foreground` → `card` | 6.17:1 | 4.5 | 通过 | 辅助字/卡片 AA |
| 海盐 `sea` | 浅色 | `muted-foreground` → `muted` | 5.03:1 | 4.5 | 通过 | 辅助字/柔和块 AA |
| 海盐 `sea` | 浅色 | `accent-foreground` → `accent` | 12.14:1 | 4.5 | 通过 | 高亮行文字/高亮底 |
| 海盐 `sea` | 浅色 | `primary-foreground` → `primary` | 4.98:1 | 4.5 | 通过 | 主色上文字/主色 |
| 海盐 `sea` | 浅色 | `primary-foreground` → `amber-deep` | 8.36:1 | 4.5 | 通过 | 主色上文字/主色按下态 |
| 海盐 `sea` | 浅色 | `amber-ink` → `background` | 7.72:1 | 4.5 | 通过 | 链接强调字/页面底 |
| 海盐 `sea` | 浅色 | `amber-ink` → `card` | 8.36:1 | 4.5 | 通过 | 链接强调字/卡片 |
| 海盐 `sea` | 浅色 | `amber-ink` → `amber-soft` | 6.81:1 | 4.5 | 通过 | 链接强调字/强调软底 |
| 海盐 `sea` | 浅色 | `destructive` → `background` | 6.14:1 | 4.5 | 通过 | 错误文字/页面底 |
| 海盐 `sea` | 浅色 | `destructive` → `card` | 6.65:1 | 4.5 | 通过 | 错误文字/卡片 |
| 海盐 `sea` | 浅色 | `destructive-foreground` → `destructive` | 6.54:1 | 4.5 | 通过 | 危险底上文字/危险底 |
| 海盐 `sea` | 浅色 | `pink-ink` → `pink` | 5.99:1 | 4.5 | 通过 | 空位文字/空位软底 |
| 海盐 `sea` | 浅色 | `green` → `green-soft` | 5.06:1 | 4.5 | 通过 | 成功文字/成功软底 |
| 海盐 `sea` | 浅色 | `green` → `background` | 5.81:1 | 4.5 | 通过 | 成功文字/页面底 |
| 海盐 `sea` | 浅色 | `green` → `card` | 6.29:1 | 4.5 | 通过 | 成功文字/卡片 |
| 海盐 `sea` | 浅色 | `ring` → `background` | 4.60:1 | 3.0 | 通过 | 焦点环/页面底 |
| 海盐 `sea` | 浅色 | `ring` → `card` | 4.98:1 | 3.0 | 通过 | 焦点环/卡片 |
| 海盐 `sea` | 浅色 | `ring` → `amber-soft` | 4.06:1 | 3.0 | 通过 | 焦点环/强调软底 |
| 海盐 `sea` | 浅色 | `input` → `background` | 3.10:1 | 3.0 | 通过 | 输入描边/页面底 |
| 海盐 `sea` | 浅色 | `input` → `card` | 3.36:1 | 3.0 | 通过 | 输入描边/卡片 |
| 海盐 `sea` | 浅色 | `amber-line` → `card` | 4.98:1 | 3.0 | 通过 | 选中描边/卡片 |
| 海盐 `sea` | 浅色 | `amber-line` → `amber-soft` | 4.06:1 | 3.0 | 通过 | 选中描边/强调软底 |
| 樱花 `sakura` | 浅色 | `foreground` → `background` | 15.31:1 | 7.0 | 通过 | 主文字/页面底 AAA |
| 樱花 `sakura` | 浅色 | `foreground` → `card` | 16.46:1 | 7.0 | 通过 | 主文字/卡片 AAA |
| 樱花 `sakura` | 浅色 | `card-foreground` → `card` | 16.46:1 | 7.0 | 通过 | 卡片文字/卡片 AAA |
| 樱花 `sakura` | 浅色 | `popover-foreground` → `popover` | 16.46:1 | 7.0 | 通过 | 弹层文字/弹层 AAA |
| 樱花 `sakura` | 浅色 | `ink-2` → `background` | 10.60:1 | 7.0 | 通过 | 次级正文/页面底 AAA |
| 樱花 `sakura` | 浅色 | `ink-2` → `card` | 11.39:1 | 7.0 | 通过 | 次级正文/卡片 AAA |
| 樱花 `sakura` | 浅色 | `secondary-foreground` → `secondary` | 11.08:1 | 7.0 | 通过 | 面板次级字/面板底 AAA |
| 樱花 `sakura` | 浅色 | `muted-foreground` → `background` | 5.84:1 | 4.5 | 通过 | 辅助字/页面底 AA |
| 樱花 `sakura` | 浅色 | `muted-foreground` → `card` | 6.28:1 | 4.5 | 通过 | 辅助字/卡片 AA |
| 樱花 `sakura` | 浅色 | `muted-foreground` → `muted` | 5.09:1 | 4.5 | 通过 | 辅助字/柔和块 AA |
| 樱花 `sakura` | 浅色 | `accent-foreground` → `accent` | 11.91:1 | 4.5 | 通过 | 高亮行文字/高亮底 |
| 樱花 `sakura` | 浅色 | `primary-foreground` → `primary` | 5.09:1 | 4.5 | 通过 | 主色上文字/主色 |
| 樱花 `sakura` | 浅色 | `primary-foreground` → `amber-deep` | 8.38:1 | 4.5 | 通过 | 主色上文字/主色按下态 |
| 樱花 `sakura` | 浅色 | `amber-ink` → `background` | 7.79:1 | 4.5 | 通过 | 链接强调字/页面底 |
| 樱花 `sakura` | 浅色 | `amber-ink` → `card` | 8.38:1 | 4.5 | 通过 | 链接强调字/卡片 |
| 樱花 `sakura` | 浅色 | `amber-ink` → `amber-soft` | 6.79:1 | 4.5 | 通过 | 链接强调字/强调软底 |
| 樱花 `sakura` | 浅色 | `destructive` → `background` | 6.18:1 | 4.5 | 通过 | 错误文字/页面底 |
| 樱花 `sakura` | 浅色 | `destructive` → `card` | 6.65:1 | 4.5 | 通过 | 错误文字/卡片 |
| 樱花 `sakura` | 浅色 | `destructive-foreground` → `destructive` | 6.54:1 | 4.5 | 通过 | 危险底上文字/危险底 |
| 樱花 `sakura` | 浅色 | `pink-ink` → `pink` | 5.99:1 | 4.5 | 通过 | 空位文字/空位软底 |
| 樱花 `sakura` | 浅色 | `green` → `green-soft` | 5.06:1 | 4.5 | 通过 | 成功文字/成功软底 |
| 樱花 `sakura` | 浅色 | `green` → `background` | 5.85:1 | 4.5 | 通过 | 成功文字/页面底 |
| 樱花 `sakura` | 浅色 | `green` → `card` | 6.29:1 | 4.5 | 通过 | 成功文字/卡片 |
| 樱花 `sakura` | 浅色 | `ring` → `background` | 4.73:1 | 3.0 | 通过 | 焦点环/页面底 |
| 樱花 `sakura` | 浅色 | `ring` → `card` | 5.09:1 | 3.0 | 通过 | 焦点环/卡片 |
| 樱花 `sakura` | 浅色 | `ring` → `amber-soft` | 4.12:1 | 3.0 | 通过 | 焦点环/强调软底 |
| 樱花 `sakura` | 浅色 | `input` → `background` | 3.12:1 | 3.0 | 通过 | 输入描边/页面底 |
| 樱花 `sakura` | 浅色 | `input` → `card` | 3.36:1 | 3.0 | 通过 | 输入描边/卡片 |
| 樱花 `sakura` | 浅色 | `amber-line` → `card` | 5.09:1 | 3.0 | 通过 | 选中描边/卡片 |
| 樱花 `sakura` | 浅色 | `amber-line` → `amber-soft` | 4.12:1 | 3.0 | 通过 | 选中描边/强调软底 |
| 暖阳 `warm` | 深色 | `foreground` → `background` | 15.48:1 | 7.0 | 通过 | 主文字/页面底 AAA |
| 暖阳 `warm` | 深色 | `foreground` → `card` | 14.20:1 | 7.0 | 通过 | 主文字/卡片 AAA |
| 暖阳 `warm` | 深色 | `card-foreground` → `card` | 14.20:1 | 7.0 | 通过 | 卡片文字/卡片 AAA |
| 暖阳 `warm` | 深色 | `popover-foreground` → `popover` | 14.20:1 | 7.0 | 通过 | 弹层文字/弹层 AAA |
| 暖阳 `warm` | 深色 | `ink-2` → `background` | 11.35:1 | 7.0 | 通过 | 次级正文/页面底 AAA |
| 暖阳 `warm` | 深色 | `ink-2` → `card` | 10.41:1 | 7.0 | 通过 | 次级正文/卡片 AAA |
| 暖阳 `warm` | 深色 | `secondary-foreground` → `secondary` | 10.75:1 | 7.0 | 通过 | 面板次级字/面板底 AAA |
| 暖阳 `warm` | 深色 | `muted-foreground` → `background` | 7.62:1 | 4.5 | 通过 | 辅助字/页面底 AA |
| 暖阳 `warm` | 深色 | `muted-foreground` → `card` | 6.99:1 | 4.5 | 通过 | 辅助字/卡片 AA |
| 暖阳 `warm` | 深色 | `muted-foreground` → `muted` | 6.44:1 | 4.5 | 通过 | 辅助字/柔和块 AA |
| 暖阳 `warm` | 深色 | `accent-foreground` → `accent` | 12.00:1 | 4.5 | 通过 | 高亮行文字/高亮底 |
| 暖阳 `warm` | 深色 | `primary-foreground` → `primary` | 9.15:1 | 4.5 | 通过 | 主色上文字/主色 |
| 暖阳 `warm` | 深色 | `primary-foreground` → `amber-deep` | 6.38:1 | 4.5 | 通过 | 主色上文字/主色按下态 |
| 暖阳 `warm` | 深色 | `amber-ink` → `background` | 11.25:1 | 4.5 | 通过 | 链接强调字/页面底 |
| 暖阳 `warm` | 深色 | `amber-ink` → `card` | 10.32:1 | 4.5 | 通过 | 链接强调字/卡片 |
| 暖阳 `warm` | 深色 | `amber-ink` → `amber-soft` | 9.50:1 | 4.5 | 通过 | 链接强调字/强调软底 |
| 暖阳 `warm` | 深色 | `destructive` → `background` | 7.85:1 | 4.5 | 通过 | 错误文字/页面底 |
| 暖阳 `warm` | 深色 | `destructive` → `card` | 7.20:1 | 4.5 | 通过 | 错误文字/卡片 |
| 暖阳 `warm` | 深色 | `destructive-foreground` → `destructive` | 7.98:1 | 4.5 | 通过 | 危险底上文字/危险底 |
| 暖阳 `warm` | 深色 | `pink-ink` → `pink` | 8.27:1 | 4.5 | 通过 | 空位文字/空位软底 |
| 暖阳 `warm` | 深色 | `green` → `green-soft` | 6.84:1 | 4.5 | 通过 | 成功文字/成功软底 |
| 暖阳 `warm` | 深色 | `green` → `background` | 9.82:1 | 4.5 | 通过 | 成功文字/页面底 |
| 暖阳 `warm` | 深色 | `green` → `card` | 9.00:1 | 4.5 | 通过 | 成功文字/卡片 |
| 暖阳 `warm` | 深色 | `ring` → `background` | 9.60:1 | 3.0 | 通过 | 焦点环/页面底 |
| 暖阳 `warm` | 深色 | `ring` → `card` | 8.81:1 | 3.0 | 通过 | 焦点环/卡片 |
| 暖阳 `warm` | 深色 | `ring` → `amber-soft` | 8.11:1 | 3.0 | 通过 | 焦点环/强调软底 |
| 暖阳 `warm` | 深色 | `input` → `background` | 4.55:1 | 3.0 | 通过 | 输入描边/页面底 |
| 暖阳 `warm` | 深色 | `input` → `card` | 4.18:1 | 3.0 | 通过 | 输入描边/卡片 |
| 暖阳 `warm` | 深色 | `amber-line` → `card` | 8.81:1 | 3.0 | 通过 | 选中描边/卡片 |
| 暖阳 `warm` | 深色 | `amber-line` → `amber-soft` | 8.11:1 | 3.0 | 通过 | 选中描边/强调软底 |
| 森林 `forest` | 深色 | `foreground` → `background` | 15.84:1 | 7.0 | 通过 | 主文字/页面底 AAA |
| 森林 `forest` | 深色 | `foreground` → `card` | 14.44:1 | 7.0 | 通过 | 主文字/卡片 AAA |
| 森林 `forest` | 深色 | `card-foreground` → `card` | 14.44:1 | 7.0 | 通过 | 卡片文字/卡片 AAA |
| 森林 `forest` | 深色 | `popover-foreground` → `popover` | 14.44:1 | 7.0 | 通过 | 弹层文字/弹层 AAA |
| 森林 `forest` | 深色 | `ink-2` → `background` | 12.96:1 | 7.0 | 通过 | 次级正文/页面底 AAA |
| 森林 `forest` | 深色 | `ink-2` → `card` | 11.82:1 | 7.0 | 通过 | 次级正文/卡片 AAA |
| 森林 `forest` | 深色 | `secondary-foreground` → `secondary` | 12.40:1 | 7.0 | 通过 | 面板次级字/面板底 AAA |
| 森林 `forest` | 深色 | `muted-foreground` → `background` | 8.22:1 | 4.5 | 通过 | 辅助字/页面底 AA |
| 森林 `forest` | 深色 | `muted-foreground` → `card` | 7.49:1 | 4.5 | 通过 | 辅助字/卡片 AA |
| 森林 `forest` | 深色 | `muted-foreground` → `muted` | 6.37:1 | 4.5 | 通过 | 辅助字/柔和块 AA |
| 森林 `forest` | 深色 | `accent-foreground` → `accent` | 10.61:1 | 4.5 | 通过 | 高亮行文字/高亮底 |
| 森林 `forest` | 深色 | `primary-foreground` → `primary` | 8.51:1 | 4.5 | 通过 | 主色上文字/主色 |
| 森林 `forest` | 深色 | `primary-foreground` → `amber-deep` | 6.49:1 | 4.5 | 通过 | 主色上文字/主色按下态 |
| 森林 `forest` | 深色 | `amber-ink` → `background` | 10.75:1 | 4.5 | 通过 | 链接强调字/页面底 |
| 森林 `forest` | 深色 | `amber-ink` → `card` | 9.80:1 | 4.5 | 通过 | 链接强调字/卡片 |
| 森林 `forest` | 深色 | `amber-ink` → `amber-soft` | 8.33:1 | 4.5 | 通过 | 链接强调字/强调软底 |
| 森林 `forest` | 深色 | `destructive` → `background` | 7.96:1 | 4.5 | 通过 | 错误文字/页面底 |
| 森林 `forest` | 深色 | `destructive` → `card` | 7.26:1 | 4.5 | 通过 | 错误文字/卡片 |
| 森林 `forest` | 深色 | `destructive-foreground` → `destructive` | 7.98:1 | 4.5 | 通过 | 危险底上文字/危险底 |
| 森林 `forest` | 深色 | `pink-ink` → `pink` | 8.27:1 | 4.5 | 通过 | 空位文字/空位软底 |
| 森林 `forest` | 深色 | `green` → `green-soft` | 6.84:1 | 4.5 | 通过 | 成功文字/成功软底 |
| 森林 `forest` | 深色 | `green` → `background` | 9.95:1 | 4.5 | 通过 | 成功文字/页面底 |
| 森林 `forest` | 深色 | `green` → `card` | 9.07:1 | 4.5 | 通过 | 成功文字/卡片 |
| 森林 `forest` | 深色 | `ring` → `background` | 9.02:1 | 3.0 | 通过 | 焦点环/页面底 |
| 森林 `forest` | 深色 | `ring` → `card` | 8.23:1 | 3.0 | 通过 | 焦点环/卡片 |
| 森林 `forest` | 深色 | `ring` → `amber-soft` | 6.99:1 | 3.0 | 通过 | 焦点环/强调软底 |
| 森林 `forest` | 深色 | `input` → `background` | 4.63:1 | 3.0 | 通过 | 输入描边/页面底 |
| 森林 `forest` | 深色 | `input` → `card` | 4.23:1 | 3.0 | 通过 | 输入描边/卡片 |
| 森林 `forest` | 深色 | `amber-line` → `card` | 8.23:1 | 3.0 | 通过 | 选中描边/卡片 |
| 森林 `forest` | 深色 | `amber-line` → `amber-soft` | 6.99:1 | 3.0 | 通过 | 选中描边/强调软底 |
| 海盐 `sea` | 深色 | `foreground` → `background` | 15.70:1 | 7.0 | 通过 | 主文字/页面底 AAA |
| 海盐 `sea` | 深色 | `foreground` → `card` | 14.11:1 | 7.0 | 通过 | 主文字/卡片 AAA |
| 海盐 `sea` | 深色 | `card-foreground` → `card` | 14.11:1 | 7.0 | 通过 | 卡片文字/卡片 AAA |
| 海盐 `sea` | 深色 | `popover-foreground` → `popover` | 14.11:1 | 7.0 | 通过 | 弹层文字/弹层 AAA |
| 海盐 `sea` | 深色 | `ink-2` → `background` | 12.46:1 | 7.0 | 通过 | 次级正文/页面底 AAA |
| 海盐 `sea` | 深色 | `ink-2` → `card` | 11.20:1 | 7.0 | 通过 | 次级正文/卡片 AAA |
| 海盐 `sea` | 深色 | `secondary-foreground` → `secondary` | 11.79:1 | 7.0 | 通过 | 面板次级字/面板底 AAA |
| 海盐 `sea` | 深色 | `muted-foreground` → `background` | 7.76:1 | 4.5 | 通过 | 辅助字/页面底 AA |
| 海盐 `sea` | 深色 | `muted-foreground` → `card` | 6.98:1 | 4.5 | 通过 | 辅助字/卡片 AA |
| 海盐 `sea` | 深色 | `muted-foreground` → `muted` | 5.92:1 | 4.5 | 通过 | 辅助字/柔和块 AA |
| 海盐 `sea` | 深色 | `accent-foreground` → `accent` | 10.02:1 | 4.5 | 通过 | 高亮行文字/高亮底 |
| 海盐 `sea` | 深色 | `primary-foreground` → `primary` | 7.23:1 | 4.5 | 通过 | 主色上文字/主色 |
| 海盐 `sea` | 深色 | `primary-foreground` → `amber-deep` | 5.10:1 | 4.5 | 通过 | 主色上文字/主色按下态 |
| 海盐 `sea` | 深色 | `amber-ink` → `background` | 10.39:1 | 4.5 | 通过 | 链接强调字/页面底 |
| 海盐 `sea` | 深色 | `amber-ink` → `card` | 9.34:1 | 4.5 | 通过 | 链接强调字/卡片 |
| 海盐 `sea` | 深色 | `amber-ink` → `amber-soft` | 7.92:1 | 4.5 | 通过 | 链接强调字/强调软底 |
| 海盐 `sea` | 深色 | `destructive` → `background` | 7.95:1 | 4.5 | 通过 | 错误文字/页面底 |
| 海盐 `sea` | 深色 | `destructive` → `card` | 7.14:1 | 4.5 | 通过 | 错误文字/卡片 |
| 海盐 `sea` | 深色 | `destructive-foreground` → `destructive` | 7.98:1 | 4.5 | 通过 | 危险底上文字/危险底 |
| 海盐 `sea` | 深色 | `pink-ink` → `pink` | 8.27:1 | 4.5 | 通过 | 空位文字/空位软底 |
| 海盐 `sea` | 深色 | `green` → `green-soft` | 6.84:1 | 4.5 | 通过 | 成功文字/成功软底 |
| 海盐 `sea` | 深色 | `green` → `background` | 9.93:1 | 4.5 | 通过 | 成功文字/页面底 |
| 海盐 `sea` | 深色 | `green` → `card` | 8.93:1 | 4.5 | 通过 | 成功文字/卡片 |
| 海盐 `sea` | 深色 | `ring` → `background` | 7.96:1 | 3.0 | 通过 | 焦点环/页面底 |
| 海盐 `sea` | 深色 | `ring` → `card` | 7.16:1 | 3.0 | 通过 | 焦点环/卡片 |
| 海盐 `sea` | 深色 | `ring` → `amber-soft` | 6.07:1 | 3.0 | 通过 | 焦点环/强调软底 |
| 海盐 `sea` | 深色 | `input` → `background` | 4.32:1 | 3.0 | 通过 | 输入描边/页面底 |
| 海盐 `sea` | 深色 | `input` → `card` | 3.88:1 | 3.0 | 通过 | 输入描边/卡片 |
| 海盐 `sea` | 深色 | `amber-line` → `card` | 7.16:1 | 3.0 | 通过 | 选中描边/卡片 |
| 海盐 `sea` | 深色 | `amber-line` → `amber-soft` | 6.07:1 | 3.0 | 通过 | 选中描边/强调软底 |
| 樱花 `sakura` | 深色 | `foreground` → `background` | 15.65:1 | 7.0 | 通过 | 主文字/页面底 AAA |
| 樱花 `sakura` | 深色 | `foreground` → `card` | 14.25:1 | 7.0 | 通过 | 主文字/卡片 AAA |
| 樱花 `sakura` | 深色 | `card-foreground` → `card` | 14.25:1 | 7.0 | 通过 | 卡片文字/卡片 AAA |
| 樱花 `sakura` | 深色 | `popover-foreground` → `popover` | 14.25:1 | 7.0 | 通过 | 弹层文字/弹层 AAA |
| 樱花 `sakura` | 深色 | `ink-2` → `background` | 11.84:1 | 7.0 | 通过 | 次级正文/页面底 AAA |
| 樱花 `sakura` | 深色 | `ink-2` → `card` | 10.78:1 | 7.0 | 通过 | 次级正文/卡片 AAA |
| 樱花 `sakura` | 深色 | `secondary-foreground` → `secondary` | 11.35:1 | 7.0 | 通过 | 面板次级字/面板底 AAA |
| 樱花 `sakura` | 深色 | `muted-foreground` → `background` | 7.32:1 | 4.5 | 通过 | 辅助字/页面底 AA |
| 樱花 `sakura` | 深色 | `muted-foreground` → `card` | 6.66:1 | 4.5 | 通过 | 辅助字/卡片 AA |
| 樱花 `sakura` | 深色 | `muted-foreground` → `muted` | 5.83:1 | 4.5 | 通过 | 辅助字/柔和块 AA |
| 樱花 `sakura` | 深色 | `accent-foreground` → `accent` | 11.14:1 | 4.5 | 通过 | 高亮行文字/高亮底 |
| 樱花 `sakura` | 深色 | `primary-foreground` → `primary` | 6.80:1 | 4.5 | 通过 | 主色上文字/主色 |
| 樱花 `sakura` | 深色 | `primary-foreground` → `amber-deep` | 4.96:1 | 4.5 | 通过 | 主色上文字/主色按下态 |
| 樱花 `sakura` | 深色 | `amber-ink` → `background` | 9.76:1 | 4.5 | 通过 | 链接强调字/页面底 |
| 樱花 `sakura` | 深色 | `amber-ink` → `card` | 8.89:1 | 4.5 | 通过 | 链接强调字/卡片 |
| 樱花 `sakura` | 深色 | `amber-ink` → `amber-soft` | 7.77:1 | 4.5 | 通过 | 链接强调字/强调软底 |
| 樱花 `sakura` | 深色 | `destructive` → `background` | 8.08:1 | 4.5 | 通过 | 错误文字/页面底 |
| 樱花 `sakura` | 深色 | `destructive` → `card` | 7.36:1 | 4.5 | 通过 | 错误文字/卡片 |
| 樱花 `sakura` | 深色 | `destructive-foreground` → `destructive` | 7.98:1 | 4.5 | 通过 | 危险底上文字/危险底 |
| 樱花 `sakura` | 深色 | `pink-ink` → `pink` | 8.27:1 | 4.5 | 通过 | 空位文字/空位软底 |
| 樱花 `sakura` | 深色 | `green` → `green-soft` | 6.84:1 | 4.5 | 通过 | 成功文字/成功软底 |
| 樱花 `sakura` | 深色 | `green` → `background` | 10.10:1 | 4.5 | 通过 | 成功文字/页面底 |
| 樱花 `sakura` | 深色 | `green` → `card` | 9.20:1 | 4.5 | 通过 | 成功文字/卡片 |
| 樱花 `sakura` | 深色 | `ring` → `background` | 7.57:1 | 3.0 | 通过 | 焦点环/页面底 |
| 樱花 `sakura` | 深色 | `ring` → `card` | 6.90:1 | 3.0 | 通过 | 焦点环/卡片 |
| 樱花 `sakura` | 深色 | `ring` → `amber-soft` | 6.03:1 | 3.0 | 通过 | 焦点环/强调软底 |
| 樱花 `sakura` | 深色 | `input` → `background` | 4.13:1 | 3.0 | 通过 | 输入描边/页面底 |
| 樱花 `sakura` | 深色 | `input` → `card` | 3.76:1 | 3.0 | 通过 | 输入描边/卡片 |
| 樱花 `sakura` | 深色 | `amber-line` → `card` | 6.90:1 | 3.0 | 通过 | 选中描边/卡片 |
| 樱花 `sakura` | 深色 | `amber-line` → `amber-soft` | 6.03:1 | 3.0 | 通过 | 选中描边/强调软底 |
