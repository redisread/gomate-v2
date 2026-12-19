/** UI copy mapped from stable English codes and lifecycle values (contract §7). */

const LIFECYCLE_LABELS: Record<string, string> = {
  pending_confirmation: "待确认",
  confirmed: "已成行",
  in_progress: "进行中",
  ended: "已结束",
  cancelled: "已取消",
  unformed: "未成行",
};

export function lifecycleLabel(lifecycle: string): string {
  return LIFECYCLE_LABELS[lifecycle] ?? "活动";
}

export function spotsLabel(goingCount: number, capacity: number, spotsLeft: number): string {
  return `${goingCount}/${capacity} · 还空着 ${spotsLeft} 个位`;
}

const ERROR_MESSAGES: Record<string, string> = {
  validation_failed: "填写的信息不符合要求，请检查后重试",
  unauthenticated: "请先登录",
  account_inactive: "账号已停用，无法执行此操作",
  forbidden: "你没有权限执行此操作",
  origin_not_allowed: "请求来源不被允许，请刷新页面后重试",
  not_found: "活动不存在或已不可见",
  rate_limited: "操作太频繁，请稍后再试",
  internal_error: "服务暂时不可用，请稍后重试",
  invalid_credentials: "邮箱或密码不正确",
  email_taken: "该邮箱已注册，请直接登录",
  request_key_conflict: "请求冲突，请重试",
  location_not_available: "活动地点当前不可用",
  invalid_schedule: "活动时间设置不正确",
  unknown_tag: "所选标签不存在",
  plan_changed: "活动安排有更新，已刷新最新信息，请确认后再加入",
  activity_full: "这场已满，未能加入",
  recruitment_closed: "招募已关闭，无法加入",
  activity_started: "活动已开始，无法加入",
  activity_cancelled: "活动已取消",
  activity_terminal: "活动已结束或已取消，无法执行此操作",
  activity_locked: "活动安排已锁定，无法执行此操作",
  capacity_below_going: "总名额不能小于当前参加人数",
  host_cannot_join: "你是发起人，无需加入",
  removed_cannot_rejoin: "你已被移除，无法再次加入",
  member_not_active: "对方不是当前有效成员",
  activity_not_leaveable: "活动进行中，无法退出",
  dm_request_required: "请先通过「问发起人」发送第一条消息",
  group_read_only: "活动群已只读，无法发送消息",
  blocked: "无法向对方发送消息",
  awaiting_reply: "对方还未回复，请稍候",
  cannot_ask_self: "不能向自己提问",
  op_key_conflict: "消息重复提交且内容不一致",
  stale_membership: "你的成员状态已变化，请刷新后重试",
  message_not_readable: "消息不存在或当前不可查看",
  already_reported: "你已举报过这条消息",
  not_notice_recipient: "通知不存在",
  consent_expired: "登录请求已过期",
  invalid_oauth_query: "登录请求已过期",
  invalid_redirect_uri: "无法继续",
  invalid_client: "无法继续",
};

/** Copy for the consent page's failure states (docs/design-oauth-consent.md §8). */
export const CONSENT_COPY = {
  loginSubtitleOAuth: "登录后，会回到 GoMate 应用。",
  loginFooter: "不是你操作的？关闭此页即可。",
  loading: "正在确认应用信息…",
  expiredTitle: "登录请求已过期",
  expiredBody: "请回到 GoMate 重新登录。",
  expiredFooter: "可以关闭这个标签页了。",
  close: "关闭页面",
  abnormalTitle: "无法继续",
  abnormalBody:
    "这个登录请求的返回地址不是 GoMate 应用。请不要继续，关闭此页后回到 GoMate 重新登录。",
  submitFailed: "操作未成功，请稍后重试",
  offlineNote: "在应用里退出登录，或在这里取消，都会让它立即失效。",
  redirectLabel: "授权后会回到",
  switchAccount: "换一个账号",
  allow: "允许并回到 GoMate",
  allowing: "正在回到 GoMate…",
  cancel: "取消",
  terminalAllowTitle: "正在回到 GoMate…",
  terminalCancelTitle: "已取消授权",
  terminalBody: "已交给 GoMate，可以关闭这个标签页了。",
} as const;

export function consentTitle(appName: string): string {
  return `允许「${appName}」使用你的 GoMate 账号？`;
}

export function consentDescription(appName: string): string {
  return `允许后，${appName} 会以你的身份使用 GoMate：查看和修改你的资料、活动与消息。它不会拿到你的密码。`;
}

export function currentAccountLabel(account: string): string {
  return `当前账号：${account}`;
}

export function errorMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? "操作未成功，请稍后重试";
}

export function isNetworkFailure(error: unknown): boolean {
  // ApiError carries a numeric status; anything else thrown by fetch is a transport failure.
  return !(typeof error === "object" && error !== null && "status" in error);
}
