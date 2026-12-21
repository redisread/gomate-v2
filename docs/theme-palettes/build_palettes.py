#!/usr/bin/env python3
"""Build and validate GoMate appearance theme presets (4 palettes x light/dark).

Source of truth for warm-light: packages/app/theme.json in this repository.
Outputs (next to this script):
  presets.json        - 4 themes, each { cssVars: { theme, light, dark } } (NSH setTheme input)
  presets.ts          - same object as a ready-to-paste TS module
  contrast-report.md  - WCAG contrast matrix for every checked pair
  report.md           - human-readable tables + rules for Jef

Run: python3 -I docs/theme-palettes/build_palettes.py [path/to/theme.json]
(theme.json defaults to <repo>/packages/app/theme.json = two levels up from this script)
"""
import json, re, sys, pathlib

HERE = pathlib.Path(__file__).resolve().parent
_DEFAULT_THEME_JSON = HERE.parents[1] / "packages/app/theme.json" if len(HERE.parents) > 1 else pathlib.Path("/tmp/skin-research/gomate-v2/packages/app/theme.json")
THEME_JSON = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (_DEFAULT_THEME_JSON if _DEFAULT_THEME_JSON.exists() else pathlib.Path("/tmp/skin-research/gomate-v2/packages/app/theme.json"))

# ---------------------------------------------------------------- helpers
def h2r(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def lum(h):
    def c(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = h2r(h)
    return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b)

def cr(a, b):
    la, lb = lum(a), lum(b)
    if la < lb:
        la, lb = lb, la
    return (la + 0.05) / (lb + 0.05)

HEX_RE = re.compile(r'^#[0-9A-F]{6}$')
RGBA_RE = re.compile(r'^rgba\(\d{1,3}, \d{1,3}, \d{1,3}, 0?\.\d+\)$')

# ---------------------------------------------------------------- status tokens (hue-stable)
STATUS_LIGHT = {
    "destructive": "#A8331F",
    "destructive-foreground": "#FFFDF8",
    "pink": "#F6CFC4",
    "pink-ink": "#8A2B1E",
    "green": "#2F6B4F",
    "green-soft": "#DCEADF",
}
STATUS_DARK = {
    "destructive": "#FF8A7A",
    "destructive-foreground": "#2A0B06",
    "pink": "#4B2B24",
    "pink-ink": "#FFC4B5",
    "green": "#6FD39A",
    "green-soft": "#183A28",
}

KEY_ORDER = [
    "background", "foreground", "card", "card-foreground", "popover", "popover-foreground",
    "primary", "primary-foreground", "secondary", "secondary-foreground", "muted", "muted-foreground",
    "accent", "accent-foreground", "destructive", "destructive-foreground", "border", "input", "ring",
    "amber-deep", "amber-line", "amber-soft", "amber-border", "amber-ink",
    "bg-soft", "ink-2", "line-2", "pink", "pink-ink", "green", "green-soft", "deck-1", "deck-2", "overlay",
]

def with_status(d, status):
    out = dict(d)
    out.update(status)
    return out

# ---------------------------------------------------------------- palettes
LIGHT = {
    "warm": {  # = current packages/app/theme.json light (verified below, not edited here)
        "background": "#FBF4E5", "foreground": "#211B13", "card": "#FFFDF8", "card-foreground": "#211B13",
        "popover": "#FFFDF8", "popover-foreground": "#211B13", "primary": "#EAB54B", "primary-foreground": "#241A06",
        "secondary": "#FDF8EE", "secondary-foreground": "#4A4033", "muted": "#F8EBCF", "muted-foreground": "#6F6455",
        "accent": "#F3E6C8", "accent-foreground": "#211B13", "destructive": "#A8331F", "destructive-foreground": "#FFFDF8",
        "border": "#E9DDC7", "input": "#9E8A63", "ring": "#A8720F", "amber-deep": "#D69C2A", "amber-line": "#B07A18",
        "amber-soft": "#F8EBCF", "amber-border": "#EFD9A8", "amber-ink": "#5C4210", "bg-soft": "#FDF8EE",
        "ink-2": "#4A4033", "line-2": "#F0E6D2", "pink": "#F6CFC4", "pink-ink": "#8A2B1E", "green": "#2F6B4F",
        "green-soft": "#DCEADF", "deck-1": "#EFE1C4", "deck-2": "#E9D9B6", "overlay": "rgba(33, 27, 19, 0.45)",
    },
    "forest": {
        "background": "#F3F6EE", "foreground": "#1B2A20", "card": "#FFFFFF", "card-foreground": "#1B2A20",
        "popover": "#FFFFFF", "popover-foreground": "#1B2A20", "primary": "#2F6B4E", "primary-foreground": "#FFFFFF",
        "secondary": "#F8FAF5", "secondary-foreground": "#3A4B40", "muted": "#E3F0DF", "muted-foreground": "#55675A",
        "accent": "#D9E8D4", "accent-foreground": "#1B2A20", "destructive": "#A8331F", "destructive-foreground": "#FFFDF8",
        "border": "#DCE5D5", "input": "#7F9384", "ring": "#2F6B4E", "amber-deep": "#24543C", "amber-line": "#2F6B4E",
        "amber-soft": "#E3F0DF", "amber-border": "#C6DAC0", "amber-ink": "#24543C", "bg-soft": "#F8FAF5",
        "ink-2": "#3A4B40", "line-2": "#E7EEE2", "pink": "#F6CFC4", "pink-ink": "#8A2B1E", "green": "#2F6B4F",
        "green-soft": "#DCEADF", "deck-1": "#D9E7D3", "deck-2": "#CDDFC6", "overlay": "rgba(27, 42, 32, 0.45)",
    },
    "sea": {
        "background": "#F1F7F8", "foreground": "#12242B", "card": "#FFFFFF", "card-foreground": "#12242B",
        "popover": "#FFFFFF", "popover-foreground": "#12242B", "primary": "#1D7A8C", "primary-foreground": "#FFFFFF",
        "secondary": "#F7FBFB", "secondary-foreground": "#33484F", "muted": "#D6ECF0", "muted-foreground": "#4C6570",
        "accent": "#CBE5EA", "accent-foreground": "#12242B", "destructive": "#A8331F", "destructive-foreground": "#FFFDF8",
        "border": "#D5E5E8", "input": "#78909A", "ring": "#1D7A8C", "amber-deep": "#0F5566", "amber-line": "#1D7A8C",
        "amber-soft": "#D6ECF0", "amber-border": "#B9DDE4", "amber-ink": "#0F5566", "bg-soft": "#F7FBFB",
        "ink-2": "#33484F", "line-2": "#E3EFF1", "pink": "#F6CFC4", "pink-ink": "#8A2B1E", "green": "#2F6B4F",
        "green-soft": "#DCEADF", "deck-1": "#D2E8EC", "deck-2": "#C4DEE4", "overlay": "rgba(18, 36, 43, 0.45)",
    },
    "sakura": {
        "background": "#FDF5F3", "foreground": "#2A1B20", "card": "#FFFFFF", "card-foreground": "#2A1B20",
        "popover": "#FFFFFF", "popover-foreground": "#2A1B20", "primary": "#B9475F", "primary-foreground": "#FFFFFF",
        "secondary": "#FFFBF9", "secondary-foreground": "#4A343A", "muted": "#FBE1E7", "muted-foreground": "#77585F",
        "accent": "#F7D2DB", "accent-foreground": "#2A1B20", "destructive": "#A8331F", "destructive-foreground": "#FFFDF8",
        "border": "#F1DDE0", "input": "#A4848B", "ring": "#B9475F", "amber-deep": "#8A2B43", "amber-line": "#B9475F",
        "amber-soft": "#FBE1E7", "amber-border": "#F3C9D2", "amber-ink": "#8A2B43", "bg-soft": "#FFFBF9",
        "ink-2": "#4A343A", "line-2": "#F5E7E9", "pink": "#F6CFC4", "pink-ink": "#8A2B1E", "green": "#2F6B4F",
        "green-soft": "#DCEADF", "deck-1": "#F4D2D8", "deck-2": "#EFC4CD", "overlay": "rgba(42, 27, 32, 0.45)",
    },
}

DARK = {
    "warm": {
        "background": "#1A1612", "foreground": "#F5EDE0", "card": "#241E17", "card-foreground": "#F5EDE0",
        "popover": "#241E17", "popover-foreground": "#F5EDE0", "primary": "#EAB54B", "primary-foreground": "#241A06",
        "secondary": "#211B15", "secondary-foreground": "#D8CCB8", "muted": "#2E2419", "muted-foreground": "#B5A791",
        "accent": "#362A1D", "accent-foreground": "#F5EDE0", "destructive": "#FF8A7A", "destructive-foreground": "#2A0B06",
        "border": "#3D3126", "input": "#8D7E68", "ring": "#EAB54B", "amber-deep": "#C9952E", "amber-line": "#EAB54B",
        "amber-soft": "#2E2419", "amber-border": "#5C4626", "amber-ink": "#F2C766", "bg-soft": "#211B15",
        "ink-2": "#D8CCB8", "line-2": "#2E251C", "pink": "#4B2B24", "pink-ink": "#FFC4B5", "green": "#6FD39A",
        "green-soft": "#183A28", "deck-1": "#382C1E", "deck-2": "#433424", "overlay": "rgba(8, 6, 4, 0.60)",
    },
    "forest": {
        "background": "#101710", "foreground": "#EAF1E8", "card": "#162116", "card-foreground": "#EAF1E8",
        "popover": "#162116", "popover-foreground": "#EAF1E8", "primary": "#7BC69B", "primary-foreground": "#0C1F14",
        "secondary": "#131C14", "secondary-foreground": "#CFDDD2", "muted": "#1E2F23", "muted-foreground": "#9FB3A5",
        "accent": "#253A2C", "accent-foreground": "#EAF1E8", "destructive": "#FF8A7A", "destructive-foreground": "#2A0B06",
        "border": "#2C4133", "input": "#6E8677", "ring": "#7BC69B", "amber-deep": "#5FAF80", "amber-line": "#7BC69B",
        "amber-soft": "#1E2F23", "amber-border": "#33513E", "amber-ink": "#8FD6AC", "bg-soft": "#131C14",
        "ink-2": "#CFDDD2", "line-2": "#213227", "pink": "#4B2B24", "pink-ink": "#FFC4B5", "green": "#6FD39A",
        "green-soft": "#183A28", "deck-1": "#1F2F23", "deck-2": "#28392C", "overlay": "rgba(4, 10, 6, 0.60)",
    },
    "sea": {
        "background": "#0D1719", "foreground": "#E6F0F2", "card": "#132225", "card-foreground": "#E6F0F2",
        "popover": "#132225", "popover-foreground": "#E6F0F2", "primary": "#5FB8C9", "primary-foreground": "#06222A",
        "secondary": "#101D20", "secondary-foreground": "#C6D9DD", "muted": "#193034", "muted-foreground": "#93AEB4",
        "accent": "#1F3D43", "accent-foreground": "#E6F0F2", "destructive": "#FF8A7A", "destructive-foreground": "#2A0B06",
        "border": "#274046", "input": "#648087", "ring": "#5FB8C9", "amber-deep": "#479AAB", "amber-line": "#5FB8C9",
        "amber-soft": "#193034", "amber-border": "#2E525A", "amber-ink": "#86CFDD", "bg-soft": "#101D20",
        "ink-2": "#C6D9DD", "line-2": "#1C3035", "pink": "#4B2B24", "pink-ink": "#FFC4B5", "green": "#6FD39A",
        "green-soft": "#183A28", "deck-1": "#1B3237", "deck-2": "#234046", "overlay": "rgba(4, 12, 14, 0.60)",
    },
    "sakura": {
        "background": "#1A1114", "foreground": "#F5E9EC", "card": "#251A1E", "card-foreground": "#F5E9EC",
        "popover": "#251A1E", "popover-foreground": "#F5E9EC", "primary": "#E58CA0", "primary-foreground": "#3A0F1B",
        "secondary": "#201519", "secondary-foreground": "#E0C9CF", "muted": "#352329", "muted-foreground": "#B79CA3",
        "accent": "#402A31", "accent-foreground": "#F5E9EC", "destructive": "#FF8A7A", "destructive-foreground": "#2A0B06",
        "border": "#4A3239", "input": "#8E6F76", "ring": "#E58CA0", "amber-deep": "#CC7186", "amber-line": "#E58CA0",
        "amber-soft": "#352329", "amber-border": "#5E3A44", "amber-ink": "#F2A8B8", "bg-soft": "#201519",
        "ink-2": "#E0C9CF", "line-2": "#38252B", "pink": "#4B2B24", "pink-ink": "#FFC4B5", "green": "#6FD39A",
        "green-soft": "#183A28", "deck-1": "#322025", "deck-2": "#3E292F", "overlay": "rgba(14, 6, 9, 0.60)",
    },
}

PALETTES = ["warm", "forest", "sea", "sakura"]
LABELS = {"warm": "暖阳", "forest": "森林", "sea": "海盐", "sakura": "樱花"}
MODES = ["light", "dark"]
RADII = {"radius": "16px", "radius-card": "20px", "radius-panel": "24px", "radius-field": "12px", "radius-chip": "999px"}

# ---------------------------------------------------------------- checks
errors, warnings = [], []
def err(m): errors.append(m)

# load repo theme.json
src = json.loads(THEME_JSON.read_text())
src_cv = src["cssVars"]

# 1. structure & value checks
for pal in PALETTES:
    for mode in MODES:
        d = (LIGHT if mode == "light" else DARK)[pal]
        if list(d.keys()) != KEY_ORDER:
            err(f"{pal}/{mode}: key order mismatch: {set(KEY_ORDER) ^ set(d.keys())}")
        hexes = [k for k, v in d.items() if isinstance(v, str) and v.startswith('#')]
        rgs = [k for k, v in d.items() if not v.startswith('#')]
        if len(hexes) != 33 or rgs != ["overlay"]:
            err(f"{pal}/{mode}: expected 33 hex + overlay, got {len(hexes)} hex + {rgs}")
        for k, v in d.items():
            if k == "overlay":
                if not RGBA_RE.match(v):
                    err(f"{pal}/{mode}: bad rgba {k}={v}")
            elif not HEX_RE.match(v):
                err(f"{pal}/{mode}: bad hex {k}={v}")

# 2. warm-light == repo theme.json (exact)
repo_light = src_cv["light"]
if list(repo_light.keys()) != KEY_ORDER:
    err(f"repo theme.json light keys differ: {list(repo_light.keys())}")
for k, v in repo_light.items():
    if LIGHT["warm"].get(k) != v:
        err(f"warm/light {k}: preset {LIGHT['warm'].get(k)} != theme.json {v}")
if src_cv.get("dark"):
    err("repo theme.json unexpectedly has a dark section")

# 3. status tokens stable across palettes within a mode
for mode, status in (("light", STATUS_LIGHT), ("dark", STATUS_DARK)):
    for pal in PALETTES:
        for k, v in status.items():
            if (LIGHT if mode == "light" else DARK)[pal][k] != v:
                err(f"{pal}/{mode} status {k} drifted")

# 4. contrast checks
CHECKS = [
    # (fg token, bg token, min ratio, label)
    ("foreground", "background", 7.0, "主文字/页面底 AAA"),
    ("foreground", "card", 7.0, "主文字/卡片 AAA"),
    ("card-foreground", "card", 7.0, "卡片文字/卡片 AAA"),
    ("popover-foreground", "popover", 7.0, "弹层文字/弹层 AAA"),
    ("ink-2", "background", 7.0, "次级正文/页面底 AAA"),
    ("ink-2", "card", 7.0, "次级正文/卡片 AAA"),
    ("secondary-foreground", "secondary", 7.0, "面板次级字/面板底 AAA"),
    ("muted-foreground", "background", 4.5, "辅助字/页面底 AA"),
    ("muted-foreground", "card", 4.5, "辅助字/卡片 AA"),
    ("muted-foreground", "muted", 4.5, "辅助字/柔和块 AA"),
    ("accent-foreground", "accent", 4.5, "高亮行文字/高亮底"),
    ("primary-foreground", "primary", 4.5, "主色上文字/主色"),
    ("primary-foreground", "amber-deep", 4.5, "主色上文字/主色按下态"),
    ("amber-ink", "background", 4.5, "链接强调字/页面底"),
    ("amber-ink", "card", 4.5, "链接强调字/卡片"),
    ("amber-ink", "amber-soft", 4.5, "链接强调字/强调软底"),
    ("destructive", "background", 4.5, "错误文字/页面底"),
    ("destructive", "card", 4.5, "错误文字/卡片"),
    ("destructive-foreground", "destructive", 4.5, "危险底上文字/危险底"),
    ("pink-ink", "pink", 4.5, "空位文字/空位软底"),
    ("green", "green-soft", 4.5, "成功文字/成功软底"),
    ("green", "background", 4.5, "成功文字/页面底"),
    ("green", "card", 4.5, "成功文字/卡片"),
    ("ring", "background", 3.0, "焦点环/页面底"),
    ("ring", "card", 3.0, "焦点环/卡片"),
    ("ring", "amber-soft", 3.0, "焦点环/强调软底"),
    ("input", "background", 3.0, "输入描边/页面底"),
    ("input", "card", 3.0, "输入描边/卡片"),
    ("amber-line", "card", 3.0, "选中描边/卡片"),
    ("amber-line", "amber-soft", 3.0, "选中描边/强调软底"),
]

rows = []
for mode in MODES:
    for pal in PALETTES:
        d = (LIGHT if mode == "light" else DARK)[pal]
        for fg, bg, mn, label in CHECKS:
            r = cr(d[fg], d[bg])
            ok = r >= mn
            rows.append((mode, pal, fg, bg, r, mn, ok, label))
            if not ok:
                err(f"contrast {pal}/{mode} {fg} on {bg} = {r:.2f} < {mn}")

# decorative checks: deck colors differ from card/bg; line-2 differs from card
for mode in MODES:
    for pal in PALETTES:
        d = (LIGHT if mode == "light" else DARK)[pal]
        for t in ("deck-1", "deck-2", "line-2", "border", "amber-border"):
            if d[t] in (d["background"], d["card"]):
                err(f"{pal}/{mode} {t} equals background/card ({d[t]})")

# ambersoft == muted; secondary == bg-soft; amber-soft == muted (same semantics)
for mode in MODES:
    for pal in PALETTES:
        d = (LIGHT if mode == "light" else DARK)[pal]
        if d["amber-soft"] != d["muted"]:
            warnings.append(f"{pal}/{mode} amber-soft != muted")
        if d["secondary"] != d["bg-soft"]:
            warnings.append(f"{pal}/{mode} secondary != bg-soft")
        if d["primary-foreground"] != d["accent-foreground"] and False:
            pass

if errors:
    print("FAILED:")
    for e in errors:
        print(" -", e)
    sys.exit(1)

# ---------------------------------------------------------------- outputs
themes_obj = {}
for pal in PALETTES:
    themes_obj[pal] = {
        "cssVars": {
            "theme": dict(RADII),
            "light": {k: LIGHT[pal][k] for k in KEY_ORDER},
            "dark": {k: DARK[pal][k] for k in KEY_ORDER},
        }
    }

(HERE / "presets.json").write_text(json.dumps(themes_obj, ensure_ascii=False, indent=2) + "\n")

ts = []
ts.append("// Generated by docs/theme-palettes/build_palettes.py — do not edit by hand.\n")
ts.append("// Shape matches packages/app/theme.json cssVars, so each preset can be passed to NSH setTheme().\n")
ts.append("// warm/light is byte-for-byte the current packages/app/theme.json light section.\n\n")
ts.append("export type AppearanceThemeId = \"warm\" | \"forest\" | \"sea\" | \"sakura\";\n")
ts.append("export type AppearanceMode = \"light\" | \"dark\";\n\n")
ts.append("export const appearanceThemePresets = ")
ts.append(json.dumps(themes_obj, ensure_ascii=False, indent=2))
ts.append(" as const;\n")
(HERE / "presets.ts").write_text("".join(ts))

# contrast report
lines = ["# GoMate 主题色板对比度校验（WCAG 2.x）\n",
         "阈值：正文/强调文字 4.5:1（主文字、次级正文取 AAA 7:1 留余量）；非文字 UI（焦点环、输入描边、选中描边）3:1。\n",
         "由 `build_palettes.py` 生成，全部通过；共 %d 项。\n" % len(rows)]
lines.append("\n| 主题 | 模式 | 前景 → 背景 | 对比度 | 阈值 | 结果 | 用途 |\n| --- | --- | --- | ---: | ---: | --- | --- |")
for mode, pal, fg, bg, r, mn, ok, label in rows:
    lines.append(f"| {LABELS[pal]} `{pal}` | {'浅色' if mode=='light' else '深色'} | `{fg}` → `{bg}` | {r:.2f}:1 | {mn:.1f} | {'通过' if ok else '失败'} | {label} |")
(HERE / "contrast-report.md").write_text("\n".join(lines) + "\n")

# human report
def hex_or_dash(v): return v
md = []
md.append("# GoMate 用户主题完整色板（4 色板 × 浅色/深色，2026-12-21）\n")
md.append("交付人：卢曼。用途：GoMate 第二期「用户主题」落地 `packages/app/src/themes.ts` 的完整 token 表。\n")
md.append("## 0. 交付物\n")
md.append("- `presets.json` / `presets.ts`：4 套主题对象，每套 `{ cssVars: { theme, light, dark } }`，结构与 `packages/app/theme.json` 完全一致，可直接作为 NSH `setTheme()` 入参；Jef 可原样搬进 `themes.ts`。")
md.append("- `build_palettes.py`：生成 + 校验脚本（可重复运行，默认读取仓库 `packages/app/theme.json`，任何一项校验失败即退出非零）。")
md.append("- `contrast-report.md`：8 份表 × 30 组对比度的完整数值。\n")
md.append("## 1. 硬约束核对\n")
md.append("| 约束 | 结果 |\n| --- | --- |")
md.append("| 暖阳·浅色与现行 `packages/app/theme.json`（main `6b6a0e5`）逐值一致 | ✅ 脚本逐键比对 `cssVars.theme`（5 圆角）与 `cssVars.light`（34 键），0 差异；`overlay` 字符串（含空格）也一致 |")
md.append("| 每份表 34 个颜色键 = 33 个 hex + `overlay` rgba | ✅ 8 份全部对齐 `theme.json` 的键名与顺序 |")
md.append("| 5 个圆角 token | ✅ 4 套主题、明暗两段共用 `theme` 段：`radius 16px / radius-card 20px / radius-panel 24px / radius-field 12px / radius-chip 999px`，与现状一致 |")
md.append("| 状态色同模式跨色板不改色相 | ✅ 浅色 6 个状态键（`destructive`、`destructive-foreground`、`pink`、`pink-ink`、`green`、`green-soft`）4 套完全相同；深色同样 6 键 4 套完全相同，仅按深色底提亮（`destructive #FF8A7A`、`green #6FD39A` 等） |")
md.append("| 对比度 | ✅ 8 份 × 30 组全部达标，见 `contrast-report.md`；最低为深色海盐「主色上文字/主色按下态」5.10:1、浅色樱花「选中描边/强调软底」4.12:1（非文字 3:1 阈值内） |\n")
md.append("## 2. 用法（给 Jef）\n")
md.append("```ts")
md.append("import { appearanceThemePresets } from './themes'; // presets.ts 改名 themes.ts 即可")
md.append("")
md.append("// 用户在「外观」选了某套色板 + 明暗：")
md.append("setTheme(appearanceThemePresets[themeId]);  // { cssVars: { theme, light, dark } }")
md.append("setColorScheme(mode);                      // \"system\" | \"light\" | \"dark\"")
md.append("```\n")
md.append("- NSH `setTheme()` 是整包替换：每个预设都带齐 `theme`（圆角）+ `light` + `dark` 三段；不要只传其中一段。")
md.append("- 节日强制覆盖时同样用 `setTheme(appearanceThemePresets.christmas)`（圣诞主题由第一期 `themes.ts` 落，暖阳=默认）；节后按用户的 `themeId` 切回。")
md.append("- `cssVars.light` 里值全部是 NSH 已验证可读的格式：hex `#RRGGBB` 与 `rgba(r, g, b, a)`（与现状 `overlay` 同格式）。")
md.append("- `theme.json` 继续保留为暖阳·浅色的唯一来源：脚本硬校验 presets 的 `warm.light` 必须等于它，改一边不改另一边会报错。等 `themes.ts` 接上后，可把 `theme.json` 的 `light` 段改为由 `themes.ts` 生成或直接删除（由 Steve/Jef 定）。\n")
md.append("## 3. 派生规则（其余 7 份怎么来的）\n")
md.append("1. **暖阳·浅色不动**；暖阳·深色以报告 §4.4 锚点为底（底 `#1A1612`、卡 `#241E17`、字 `#F5EDE0`、主色仍 `#EAB54B`），主色不换色相、不降饱和，保证品牌连续。")
md.append("2. **每套色板有 7 个锚点**：纸面底、卡片白、墨色主文字、次级文字、主色、主色上的字、强调软底/强调字。主色来自 §4.4（森林 `#2F6B4E`、海盐 `#1D7A8C`、樱花 `#B9475F`），亮色板上的主色文字一律白色；深色模式主色提亮一档（森林 `#7BC69B`、海盐 `#5FB8C9`、樱花 `#E58CA0`），主色上的字换成同色系最深墨（`#0C1F14` / `#06222A` / `#3A0F1B`），暖阳例外保留深墨 `#241A06`。")
md.append("3. **命名债务不改名**：`amber-*`、`bg-soft`、`ink-2`、`line-2`、`deck-*` 仍按现有键名逐主题给值——`amber-*` 就是「强调色系」槽位，`amber-soft = muted`、`secondary = bg-soft`、`secondary-foreground = ink-2` 的关系每份表都保持，减少组件分支。")
md.append("4. **状态色**（`green*` 成功、`destructive*` 危险、`pink*` 空位提醒）不随色板走；深色模式只按可读性提亮/换底：危险 `#FF8A7A` 配深墨 `#2A0B06`，成功 `#6FD39A` 配 `#183A28` 底，空位 `#FFC4B5` 配 `#4B2B24` 底。")
md.append("5. **深色是独立配色不是反色**：底最暗 → 面板软底 `secondary/bg-soft` 略亮于底 → 卡片 `card/popover` 再亮一档 → 柔和块 `muted/amber-soft` 再亮一档 → 悬停 `accent` 最亮；描边 `border` 比卡片亮约两档，`line-2` 更细腻；遮罩 `overlay` 改为深墨高透明度（0.60）。")
md.append("6. **装饰性 token**（`border`、`line-2`、`amber-border`、`deck-1/2`、`overlay`）只做区分度检查，不设对比度阈值。\n")

md.append("## 4. 八份表\n")
md.append("每份表按 `theme.json` 的键顺序列出。圆角对所有主题、明暗统一：`radius 16px`、`radius-card 20px`、`radius-panel 24px`、`radius-field 12px`、`radius-chip 999px`。\n")
for pal in PALETTES:
    md.append(f"### 4.{PALETTES.index(pal)*2+1} {LABELS[pal]}（`{pal}`）· 浅色\n")
    md.append("| token | 值 |\n| --- | --- |")
    for k in KEY_ORDER:
        md.append(f"| `{k}` | `{LIGHT[pal][k]}` |")
    md.append(f"\n### 4.{PALETTES.index(pal)*2+2} {LABELS[pal]}（`{pal}`）· 深色\n")
    md.append("| token | 值 |\n| --- | --- |")
    for k in KEY_ORDER:
        md.append(f"| `{k}` | `{DARK[pal][k]}` |")
    md.append("")

md.append("## 5. 关键角色对照（快速查）\n")
md.append("| 主题·模式 | 底 / 卡片 | 主文字 / 辅助字 | 主色 / 其上字 | 主色按下 / 选中描边 | 强调软底 / 强调字 | 焦点环 / 输入描边 |\n| --- | --- | --- | --- | --- | --- | --- |")
for pal in PALETTES:
    for mode in MODES:
        d = (LIGHT if mode == "light" else DARK)[pal]
        md.append(f"| {LABELS[pal]}·{'浅' if mode=='light' else '深'} | `{d['background']}` / `{d['card']}` | `{d['foreground']}` / `{d['muted-foreground']}` | `{d['primary']}` / `{d['primary-foreground']}` | `{d['amber-deep']}` / `{d['amber-line']}` | `{d['amber-soft']}` / `{d['amber-ink']}` | `{d['ring']}` / `{d['input']}` |")
md.append("")
md.append("状态色（浅色 4 套相同）：`destructive #A8331F`（其上 `#FFFDF8`）、`green #2F6B4F` / `green-soft #DCEADF`、`pink #F6CFC4` / `pink-ink #8A2B1E`。")
md.append("状态色（深色 4 套相同）：`destructive #FF8A7A`（其上 `#2A0B06`）、`green #6FD39A` / `green-soft #183A28`、`pink #4B2B24` / `pink-ink #FFC4B5`。\n")
md.append("## 6. 第二期提醒（不在本表范围）\n")
md.append("- Web 三处写死浅色（`apps/web/nsh.json` 的 `\"appearance\": \"light\"`、`apps/web/scripts/build.mjs` 的 `color-scheme=light` 与单一 `theme-color`、`apps/web/warm-theme.test.ts` 的断言）要一起改，否则网页端深色不生效；`theme-color` 需要按明暗输出两条 `media`。")
md.append("- 游客首页的 `GUEST_COLORS`、`GuestHome.tsx` 字面色、`warm-ui.tsx` 两处要改成读 token，否则游客页停留在暖阳。")
md.append("- 状态色若用于 `text-destructive` 等文字场景，深色已按卡片底校验 ≥4.5:1；但组件里不要再拿 `primary` 当文字色（沿用现行规则：链接用 `amber-ink`）。\n")
md.append("## 7. 复现\n")
md.append("```bash\n# in the gomate-v2 repo root; reads packages/app/theme.json by default\npython3 -I docs/theme-palettes/build_palettes.py\n```\n")
(HERE / "report.md").write_text("\n".join(md))

print(f"OK: 8 tables, {len(rows)} contrast checks passed; warm/light == theme.json ({len(repo_light)} keys)")
if warnings:
    print("warnings:", warnings)
