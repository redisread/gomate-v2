# PR #60 验收证据：随机生成头像（#54）

- 方式：真实 Chrome（headless CDP），本地 `apps/web/dist` 构建 + 本地 stub API（`/v1/avatars/<seed>.svg` 由 `@winkfold/avatars/core` 真实渲染 Doodles SVG）。
- 窄屏 390×844（2x）、宽屏 1280×900；seed 与接口调用记录来自 `/__state`。

## 截图

> 截图文件已按 #86 策略从工作树移除，可在 git 历史中查看或重新运行测试生成；以下保留当时的验收记录。

- `01-narrow-me-default.png`
- `02-narrow-edit-default.png`
- `03-narrow-edit-random-preview.png`
- `04-narrow-edit-reroll.png`
- `05-narrow-me-saved-random.png`
- `06-narrow-edit-reset-draft.png`
- `07-narrow-me-restored-default.png`
- `08-wide-edit-dialog-random.png`
- `09-wide-me-saved-random.png`

## 断言（全部通过）

- PASS narrow me shows default Doodles avatar — `[{"src": "http://127.0.0.1:8792/v1/avatars/u-me.svg", "complete": true, "w": 64}]`
- PASS edit shows 更换头像 and 随机生成头像, no 换一个 — `"取消 编辑资料 保存 头像 更换头像 随机生成头像 支持 JPG、PNG、WebP，最大 2MB 昵称 2/30 简介 20/200 昵称会显示在你的行程和消息里；简介会显示在这个页面。"`
- PASS edit does not show 恢复默认头像 for default avatar
- PASS random preview loads /v1/avatars/<32 alnum>.svg — `"tsaao48un8sqwl2kvol6bfmsz0u9q08r"`
- PASS random draft shows 换一个 and 恢复默认头像
- PASS random preview makes save enabled
- PASS generating did not call API yet — `{"me": {"user_id": "u-me", "name": "linmo", "nickname": "林默", "email": "linmo@example.com", "email_verified": true, "avatar_url": null, "bio": "喜欢周末在老城区散步，也喜欢拍照和速写。", "gender": "fe`
- PASS 换一个 changes preview seed locally — `{"seed1": "tsaao48un8sqwl2kvol6bfmsz0u9q08r", "seed2": "bkhzq32a98dmyx8foa6eni5loo5mifrf"}`
- PASS reroll still did not call API — `{"me": {"user_id": "u-me", "name": "linmo", "nickname": "林默", "email": "linmo@example.com", "email_verified": true, "avatar_url": null, "bio": "喜欢周末在老城区散步，也喜欢拍照和速写。", "gender": "fe`
- PASS save sent exactly one generated request with the previewed seed — `[{"seed": "bkhzq32a98dmyx8foa6eni5loo5mifrf", "at": "2026-12-21T06:07:10.652Z"}]`
- PASS saved avatar_url is the generated seed URL — `"http://127.0.0.1:8792/v1/avatars/bkhzq32a98dmyx8foa6eni5loo5mifrf.svg"`
- PASS saved random avatar renders in me page — `[{"src": "http://127.0.0.1:8792/v1/avatars/bkhzq32a98dmyx8foa6eni5loo5mifrf.svg", "complete": true, "w": 64}]`
- PASS reopened saved random avatar offers 恢复默认头像 and 随机生成头像 (not 换一个) — `"取消 编辑资料 保存 头像 更换头像 随机生成头像 恢复默认头像 支持 JPG、PNG、WebP，最大 2MB 昵称 2/30 简介 20/200 昵称会显示在你的行程和消息里；简介会显示在这个页面。"`
- PASS reset clears draft and returns to 随机生成头像
- PASS restoring default over saved random sends DELETE once — `{"me": {"user_id": "u-me", "name": "linmo", "nickname": "林默", "email": "linmo@example.com", "email_verified": true, "avatar_url": null, "bio": "喜欢周末在老城区散步，也喜欢拍照和速写。", "gender": "fe`
- PASS restored default avatar is /v1/avatars/u-me.svg and renders — `[{"src": "http://127.0.0.1:8792/v1/avatars/u-me.svg", "complete": true, "w": 64}]`
- PASS wide save applied the generated seed — `[{"seed": "bkhzq32a98dmyx8foa6eni5loo5mifrf", "at": "2026-12-21T06:07:10.652Z"}, {"seed": "89kq85ses0arckp9nhcs6jy2bozb8c3j", "at": "2026-12-21T06:07:18.800Z"}]`
- PASS wide sidebar and card both render the saved random Doodles — `[{"src": "http://127.0.0.1:8792/v1/avatars/89kq85ses0arckp9nhcs6jy2bozb8c3j.svg", "complete": true, "w": 64}, {"src": "http://127.0.0.1:8792/v1/avatars/89kq85ses0arckp9nhcs6jy2bozb`
- PASS no CSP violations — `[]`
- PASS wide page has no horizontal overflow — `0`
