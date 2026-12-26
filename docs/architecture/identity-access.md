# 认证与权限

GoMate 保留 Better Auth 的用户、账号、会话和验证体系，并保持稳定的 `users.id`。仅活跃账号可创建会话，停用会撤销会话，但不删除已有活动和报名关系。

## Web 与原生登录

- Web 端只保留普通邮箱登录/注册、`?next=` 回跳、邮箱验证和密码重置。浏览器 `/consent` 前端链路已下线。
- 原生端在 App 内完成邮箱登录/注册，调用 `POST /v1/auth/native/sign-in` 和 `POST /v1/auth/native/sign-up`，使用与业务 API 兼容的 Bearer access token 和 refresh token。
- Web 浏览器 Cookie 由应用域设置，经 Web Worker 的同源 Service Binding 传给 API。API 入口不信任客户端自报的角色或转发头。
- 原生请求直连 API 公开入口，使用 Bearer。access token 只在内存使用，refresh token 交给宿主的安全存储。

## 权限边界

| 资源 | 访问条件 |
| --- | --- |
| 城市、地点、公开活动 | 游客可读，公开 DTO 只含发起人、人数和余位 |
| 活动群与成员名单 | 当前发起人或有效成员，消息按本次加入边界裁切 |
| 私聊 | 会话两端，发送还受屏蔽和首问规则约束 |
| 正式通知 | 通知收件人 |
| 活动管理 | 本场发起人 |
| 公共数据维护 | 维护权限 |

登录回跳后重新读取页面和本人关系，不自动执行加入。退出或换账号时清除私有视图并丢弃迟到响应。
