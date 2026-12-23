/** UI copy mapped from stable English codes and lifecycle values (contract §7). */

const LIFECYCLE_LABELS: Record<string, string> = {
  pending_confirmation: "待确认",
  confirmed: "已成行",
  in_progress: "进行中",
  ended: "已结束",
  cancelled: "已取消",
  unformed: "未成行",
};

const LIFECYCLE_DESCRIPTIONS: Record<string, string> = {
  pending_confirmation: "尚未确认，到开始时再判断",
  confirmed: "确认后停止招募",
  in_progress: "已成行且已到开始时间",
  ended: "已成行且已到结束时间",
  unformed: "到开始仍未确认",
  cancelled: "发起人已取消",
};

export function lifecycleLabel(lifecycle: string): string {
  return LIFECYCLE_LABELS[lifecycle] ?? "活动";
}

export function lifecycleDescription(lifecycle: string): string {
  return LIFECYCLE_DESCRIPTIONS[lifecycle] ?? "";
}

export function spotsLabel(goingCount: number, capacity: number, spotsLeft: number): string {
  return `${goingCount}/${capacity} · 还空着 ${spotsLeft} 个位`;
}

/** Host credit on cards: "阿晴发起", or "发起人" when the host has no nickname. */
export function hostCredit(nickname: string | null | undefined): string {
  const name = (nickname ?? "").trim();
  return name.length > 0 ? `${name}发起` : "发起人";
}

export const ACTIVITY_TYPES: { value: string; label: string }[] = [
  { value: "travel", label: "旅行" },
  { value: "citywalk", label: "城市漫步" },
  { value: "hiking", label: "徒步" },
  { value: "food_and_drink", label: "美食" },
  { value: "other", label: "其他" },
];

export function activityTypeLabel(type: string): string {
  const found = ACTIVITY_TYPES.find((item) => item.value === type);
  return found?.label ?? "活动";
}

/** Status line on an activity card: open spots, full, or recruitment closed. */
export function activityCardStatus(activity: {
  going_count: number;
  capacity: number;
  spots_left: number;
  recruitment_open: boolean;
  lifecycle: string;
}): string {
  if (activity.lifecycle !== "pending_confirmation") {
    return `${lifecycleLabel(activity.lifecycle)} · ${activity.going_count}/${activity.capacity} 人`;
  }
  if (activity.spots_left <= 0) {
    return `已满员 · ${activity.going_count}/${activity.capacity} 人`;
  }
  if (!activity.recruitment_open) {
    return `招募已关闭 · ${activity.going_count}/${activity.capacity} 人`;
  }
  return spotsLabel(activity.going_count, activity.capacity, activity.spots_left);
}

/** Spots/recruitment line on a discover or place card (D01/D08). */
export function listSpotsText(activity: {
  spots_left: number;
  going_count: number;
  capacity: number;
  recruitment_open: boolean;
  lifecycle: string;
}): string {
  if (activity.lifecycle !== "pending_confirmation") return lifecycleLabel(activity.lifecycle);
  if (activity.spots_left <= 0) return "已满员";
  if (!activity.recruitment_open) return "招募已关闭";
  return `还空着 ${activity.spots_left} 个位`;
}

/** Why the signed-in viewer cannot join, following contract §3.1. */
export function cannotJoinReason(activity: {
  spots_left: number;
  recruitment_open: boolean;
  lifecycle: string;
  viewer: { left_reason: string | null } | null;
}): string {
  if (activity.viewer?.left_reason === "removed") return errorMessage("removed_cannot_rejoin");
  if (activity.spots_left <= 0) return "这场已满，未能加入";
  if (activity.lifecycle === "cancelled") return "活动已取消，不再接受报名";
  if (activity.lifecycle === "ended") return "活动已结束，不再接受报名";
  if (activity.lifecycle === "unformed") return "活动未成行，不再接受报名";
  if (activity.lifecycle === "in_progress") return "活动已开始，无法加入";
  if (!activity.recruitment_open) return errorMessage("recruitment_closed");
  return "当前无法加入";
}

/** Lifecycle status block on the activity detail page (A10–A15). */
export function activityStateCopy(lifecycle: string, spotsLeft: number): string | null {
  switch (lifecycle) {
    case "confirmed":
      return "活动已确定出发，有空位也不再接受加入。";
    case "in_progress":
      return "活动正在进行，不能再加入。";
    case "ended":
      return "这次活动已结束，可回看当时的安排。";
    case "unformed":
      return "这场活动未成行，不再接受报名。";
    case "cancelled":
      return "不用前往主地点。";
    default:
      return spotsLeft <= 0 ? "这场已满，未能加入。" : null;
  }
}

/** Dialog and action copy from the product boards (A03/A04/H06/H07/H08). */
export const ACTION_COPY = {
  back: "‹ 返回",
  joinHint: "还空着 {spots} 个位，来吗？",
  joinNote: "待确认 · 参加人数含发起人。",
  anonymousHint: "等发起人确认后才成行，私聊不占名额。",
  memberPending: "已加入，等发起人确认成行",
  memberNote: "等发起人确认成行，不自动进群。",
  signInReturnHint: "已登录，还空着 {spots} 个位；还没替你报名。",
  leaveTitle: "退出这场散步？",
  leaveBody: "你的名额将释放，活动群不再可见。与发起人的私聊不受影响。",
  leaveConfirm: "确定退出",
  leaveCancel: "留在活动",
  confirmTitle: "确定这场成行？",
  confirmBody: "确认后立即停止招募。即使有人退出，也不会重新开放；成员会收到正式通知。",
  confirmAction: "确认成行并停止招募",
  confirmCancel: "再等等",
  cancelTitle: "取消这场活动？",
  cancelBody: "原报名记录会保留，成员将收到通知。如需另发新活动，报名不会自动转移。",
  cancelAction: "确定取消活动",
  cancelCancel: "保留活动",
  removeTitle: "将{nickname}移出这场活动？",
  removeBody: "对方将收到通知，失去群权限，也不能自行重新加入。",
  removeAction: "移除成员",
  removeCancel: "保留成员",
  shareTitle: "把这次活动分享出去",
  shareBody: "分享公开活动页的链接。链接不含群聊或成员名单。",
  shareCopy: "复制活动链接",
  shareSystem: "系统分享",
  shareCancel: "取消",
  shareCopied: "活动链接已复制",
  shareCopyFailed: "复制失败，请手动复制链接",
  shareShared: "已打开系统分享",
  shareSystemFailed: "系统分享未成功，可以复制链接",
  cityTitle: "切换城市",
  citySubtitle: "只列出已开放的城市，发现与地点一起切换。",
  cityCurrent: "当前城市 ✓",
  cityNote: "目前仅开放深圳，更多城市开放后会出现在这里。",
  cityApply: "使用所选城市",
  discoverEmptyTitle: "这次没撞上合适的",
  discoverEmptyBody: "换个玩法或标签再试试？",
  discoverClearFilters: "清除筛选",
  discoverLoadMore: "继续往下滑，加载全部活动",
  discoverEnd: "已经看到全部活动了",
  discoverGuideTitle: "在左侧选一场活动",
  discoverGuideBody: "查看时间、主地点和还空着几个位，再决定要不要加入。",
  placesGuideTitle: "在左侧选一个地点",
  placesGuideBody: "看看地点介绍和这里的活动。",
  placeActivitiesEmptyTitle: "暂无可加入的活动",
  placeActivitiesEmptyBody: "想找人同行，可以看看全城的其他活动。",
  placeActivitiesEmptyBodyWide: "想找人同行，可以看看深圳的其他活动。",
  placeSeeOtherPlaces: "看深圳其他地点",
  placeSeeAll: "看全城活动",
  placeSeeAllWide: "看深圳全部活动",
  messagesEmptyTitle: "还没有消息",
  messagesEmptyBody: "活动群聊和正式通知会出现在这里。",
  tripsPlaceholder: "你的行程将在后续更新中开放。",
  mePlaceholder: "个人资料与退出登录将在后续更新中开放。",
  loginReturnSubtitle: "登录不会自动加入。回来后，由你决定。",
  loginContinue: "继续登录",
  loginCancelBack: "取消，回公开详情",
  loginBack: "返回",
  loginPlainSubtitle: "使用邮箱和密码登录，继续使用 GoMate。",
  notFoundTitle: "这个链接无法打开",
  notFoundBody: "找不到对应活动。可以从发现页重新浏览近期可参加的活动。",
  notFoundAction: "返回发现页",
  loadFailed: "加载失败",
  retry: "重试",
  loading: "加载中…",
  notJoinedYet: "已登录，还没替你报名。",
  membersTitle: "这次同行的人",
  hostManageTitle: "活动管理",
  hostRole: "发起人",
  memberRole: "成员",
  remove: "移除",
  leave: "退出活动",
  enterGroup: "进入活动群",
  confirm: "确认成行",
  cancelActivity: "取消活动",
  editActivity: "编辑活动",
} as const;

/** Publish flow (H01/H02/H09/H10/H11/H12/H14). */
export const PUBLISH_COPY = {
  formEyebrow: "发起人工作区 / 填写安排",
  formTitle: "发起活动",
  reviewEyebrow: "发布之前 / 核对安排",
  reviewTitle: "核对安排",
  successEyebrow: "发布结果",
  successTitle: "活动已经发布",
  successBody: "你是第一位同行者。活动群已建立，尚未确认成行。",
  titleLabel: "活动标题 *",
  titlePlaceholder: "南头古城巷弄散步",
  locationLabel: "主地点 *",
  locationPlaceholder: "选择主地点",
  locationDialogTitle: "选择主地点",
  locationDialogBody: "只选一处。途经地点写在路线说明里。",
  locationApply: "使用此地点",
  locationEmpty: "当前城市还没有可选的主地点",
  scheduleLabel: "起止时间 * · 深圳时间",
  startDatePlaceholder: "开始日期 2026-12-12",
  startTimePlaceholder: "开始 16:30",
  endDatePlaceholder: "结束日期 2026-12-12",
  endTimePlaceholder: "结束 18:00",
  capacityLabel: "总容量（含你） *",
  capacityPlaceholder: "5 人",
  typeLabel: "主要玩法 * / 可选标签",
  typeSingle: "主要玩法 · 单选",
  tagsMulti: "公共标签 · 可多选",
  tagsEmpty: "暂无标签",
  multiStopLabel: "多站路线",
  multiStopHint: "会在多个地点停靠；途经地点写在路线说明里。",
  descriptionLabel: "路线与说明",
  descriptionPlaceholder: "从南门牌坊走到中山公园，约 2 公里。",
  noDescription: "未填写路线与说明",
  reviewNote: "主地点与玩法已选 · 你计入总人数。",
  reviewPublishNote: "点击发布后立即公开，并自动建立活动群。",
  unpublished: "尚未发布",
  next: "下一步：核对安排",
  back: "返回修改",
  submit: "确认并发布",
  submitting: "发布中…",
  cancel: "取消",
  manage: "管理这场活动",
  viewPublic: "查看公开详情",
  loginTitle: "发起活动",
  loginPrompt: "登录后发起活动。",
  failedTitle: "发布未成功",
  scheduleHint: "结束须晚于开始，且开始时间需晚于现在。",
  networkTitle: "网络异常",
  networkHint: "请检查网络后重试。",
} as const;

/** My trips (J01/J02/J03/J04). */
export const TRIPS_COPY = {
  eyebrowUpcoming: "行程 / 我的行程",
  eyebrowPast: "行程 / 历史行程",
  title: "我的行程",
  tabUpcoming: "接下来",
  tabPast: "历史行程",
  roleAll: "全部",
  roleFilterJoined: "已加入",
  roleFilterHosted: "我发起的",
  newActivity: "＋ 发起活动",
  loading: "加载中…",
  loadingMore: "加载中…",
  loadMore: "加载更多行程",
  end: "已经看到全部行程了",
  retry: "重试",
  emptyTitle: "还没有约",
  emptyBody: "加入或发起一场活动后，会出现在这里。",
  emptyPastTitle: "还没有历史行程",
  emptyPastBody: "参加过的活动会留在这里，方便回看当时的安排。",
  emptyDiscover: "去看看活动",
  emptyPublish: "发起活动",
  viewDetail: "查看活动安排 →",
  roleHostPending: "我发起的 · 待确认成行",
  roleHostPrefix: "我发起的 · ",
  statusJoined: "已加入",
  statusJoinedPrefix: "已加入 · ",
  formerMember: "已退出 · 不再是活动成员",
} as const;

/** Edit activity (H04/H05/H12). */
export const EDIT_COPY = {
  eyebrow: "发起人工作区 / 活动安排",
  title: "编辑活动安排",
  reviewEyebrow: "发起人工作区 / 尚未保存",
  reviewTitle: "核对这次修改",
  next: "核对修改",
  save: "保存修改",
  saving: "保存中…",
  back: "返回修改",
  discard: "放弃修改",
  cancel: "取消",
  lockedLocationLabel: "主地点 · 已有报名，已锁定",
  lockedScheduleLabel: "起止时间 · 已有报名，已锁定",
  changedPrefix: "将修改：",
  unchangedNote: "未修改的字段保持不变。",
  originalDescription: "原路线说明",
  newDescription: "新路线说明",
  noChanges: "没有修改任何内容",
  noChangesHint: "改动任意一项后再核对。",
  planChangedTitle: "活动安排有更新",
  planChangedHint: "已为你刷新最新信息，请核对后再保存。",
  lockedTitle: "未能保存修改",
  lockedHint: "已有报名记录，主地点和时间已锁定。",
  reload: "重新核对",
  capacityTitle: (going: number) => `容量不能少于 ${going} 人`,
  capacityHint: (going: number) => `当前已有 ${going} 人参加，含发起人。请调整容量后再保存。`,
  networkTitle: "网络异常",
  networkHint: "请检查网络后重试。",
  notHost: "只有发起人可以编辑活动。",
  notEditable: "当前状态不可编辑活动。",
  confirmedLocked: "活动已确认成行，不能再编辑安排。",
  terminalLocked: "活动已结束或已取消，不能编辑。",
  notFound: "活动不存在或已不可见",
  backToActivity: "返回活动详情",
  loginTitle: "编辑活动",
  loginPrompt: "登录后编辑活动。",
  updated: "活动已更新",
  loading: "加载中…",
} as const;

/** Me / profile page (S06/S07), editing and account card (docs/design-profile.md). */
export const ME_COPY = {
  editEntry: "编辑资料",
  editPageTitle: "编辑资料",
  nicknameLabel: "昵称",
  nicknamePlaceholder: "1–30 字",
  nicknameCount: (count: number) => `${count}/30`,
  bioLabel: "简介",
  bioPlaceholder: "比如：周末爱逛老城区，喜欢拍照和速写",
  bioCount: (count: number) => `${count}/200`,
  bioEmptyHint: "写一句简介，让同行的人更快认识你",
  formNote: "昵称会显示在你的行程和消息里；简介会显示在这个页面。",
  cancel: "取消",
  close: "关闭",
  save: "保存",
  saving: "保存中…",
  saved: "资料已保存",
  discardTitle: "放弃修改？",
  discardBody: "你修改的昵称或简介还没有保存。",
  discardAvatarBody: "你更换的头像还没有保存。",
  discardAvatarAndTextBody: "你修改的昵称、简介和头像还没有保存。",
  discardConfirm: "放弃修改",
  discardCancel: "继续编辑",
  avatarLabel: "头像",
  avatarChange: "更换头像",
  avatarPicking: "处理中…",
  avatarReset: "恢复默认头像",
  avatarRandom: "随机生成头像",
  avatarReroll: "换一个",
  avatarHint: "支持 JPG、PNG、WebP，最大 2MB",
  avatarUnsupported: "暂不支持 GIF 等格式，请选择 JPG、PNG 或 WebP 格式的图片",
  avatarDecodeFailed: "无法读取这张图片，请选择 JPG、PNG 或 WebP 格式的图片",
  avatarTooLarge: "图片处理后仍超过 2MB，请换一张更小的图片",
  avatarPickFailed: "无法打开相册，请检查相册权限后重试",
  emailLabel: "邮箱",
  unverified: "未验证",
  verified: "已验证",
  unverifiedNote: "验证邮箱后，活动成行或取消的通知邮件才能送达。",
  sendVerification: "发送验证邮件",
  resendVerification: "重新发送验证邮件",
  verificationSending: "发送中…",
  verificationSent: "已发送，请查收邮箱；没收到可以看看垃圾邮件",
  verificationCooldown: (seconds: number) => `${seconds} 秒后可重新发送`,
  verificationRateLimited: "发送太频繁，请稍后再试",
  verificationFailed: "没发出去，请检查网络后重试",
  cityLabel: "当前城市",
  signOut: "退出登录",
  signOutTitle: "退出当前账号？",
  signOutBody: "退出后需重新登录才能查看行程与消息。所选城市仍保存在本设备。",
  signOutConfirm: "退出登录",
  signOutCancel: "继续使用",
  signOutFailed: "退出登录失败，请稍后重试",
  loading: "加载中…",
  retry: "重试",
} as const;

export function actionCopy(template: string, values: Record<string, string | number>): string {
  let text = template;
  for (const [key, value] of Object.entries(values)) {
    text = text.split(`{${key}}`).join(String(value));
  }
  return text;
}

const ERROR_MESSAGES: Record<string, string> = {
  validation_failed: "填写的信息不符合要求，请检查后重试",
  unauthenticated: "请先登录",
  account_inactive: "账号已停用，无法执行此操作",
  forbidden: "你没有权限执行此操作",
  origin_not_allowed: "请求来源不被允许，请刷新页面后重试",
  not_found: "活动不存在或已不可见",
  payload_too_large: "图片不能超过 2MB",
  rate_limited: "操作太频繁，请稍后再试",
  internal_error: "服务暂时不可用，请稍后重试",
  invalid_credentials: "邮箱或密码不正确",
  email_taken: "该邮箱已注册，请直接登录",
  invalid_token_response: "登录未完成，请稍后重试",
  keychain_write_failed: "无法安全保存登录信息，请稍后重试",
  city_not_open: "这个城市尚未开放",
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

/** Phase 2 messaging and formal notices copy (product-ui 06/07, contract §4–§5). */
export const PHASE2_COPY = {
  messagesTitle: "我的消息",
  messagesEyebrow: "消息　/　与同行者联系",
  noticesTitle: "我的通知",
  noticesEyebrow: "正式活动通知　/　仅本人可见",
  noticesRowSubtitle: "活动成行、取消与发起人提醒",
  conversationsSection: "私聊与活动群",
  conversationsEmptyTitle: "还没有消息",
  conversationsEmptyBody: "加入活动群或向发起人提问后，会话会出现在这里。",
  noticesEmptyTitle: "还没有正式通知",
  noticesEmptyBody: "活动成行、取消、提醒或被移出时，会在这里通知你。",
  noticesAll: "全部通知",
  noticesUnread: "未读",
  noticesReadAll: "全部标为已读",
  noticesMarkRead: "标为已读",
  noticesBack: "‹ 消息",
  groupEyebrow: "活动同行者　/　活动群",
  directEyebrow: "一对一　/　私聊不占名额",
  directTitle: "与{nickname}的私聊",
  groupAnnouncementLabel: "当前群公告　/　{host}",
  announcementEditorTitle: "当前群公告",
  announcementEditorEyebrow: "发起人　/　仅保留一条",
  announcementFieldLabel: "公告正文",
  announcementPlaceholder: "写一条公告…",
  announcementHint: "公告用于认人或提醒，不代替活动安排。",
  announcementUpdate: "更新公告",
  announcementWithdraw: "撤下公告",
  announcementWithdrawTitle: "撤下当前公告？",
  announcementWithdrawBody: "群里将不再显示置顶正文。撤下公告不会更改活动安排。",
  announcementWithdrawConfirm: "撤下公告",
  announcementWithdrawCancel: "保留公告",
  announcementEmptyError: "公告内容不能为空，最多 500 字。",
  messageInputPlaceholder: "说点什么…",
  send: "发送",
  sending: "发送中…",
  retrySend: "重试本条",
  sendFailedTitle: "消息未确认送达",
  sendFailedBody: "保留原文，避免重复发送。",
  awaitingReply: "等待对方回复后，再继续聊天。",
  awaitingReplySendHint: "首问已发出，对方回复后再继续聊。",
  firstMessageTitle: "第一条消息",
  firstMessagePrompt: "想先确认什么？",
  firstMessageHint: "对方回复前，只能发送一条首问。",
  askFirst: "发送首问",
  askFirstFailed: "暂时不能发送首问",
  askFirstFailedBody: "请稍后再试，未创建消息。",
  backToActivity: "回活动页",
  returnToActivity: "返回活动",
  viewActivityPlan: "查看活动安排 →",
  fromActivity: "来自活动",
  groupReadOnlyBanner: "已结束 · 群聊只读，不再接收新消息。",
  groupAccessLostTitle: "群访问资格已变更",
  groupAccessLostBody: "你已不在这个群里",
  groupAccessLostDetail: "已退出或被移出这场活动。群消息和公告不再可见，原私聊不受影响。",
  viewPublicActivity: "查看公开活动",
  blockedByMeBanner: "你已屏蔽对方，无法发送消息。",
  blockedByMeHint: "解除屏蔽后可继续私聊。",
  blockedMeBanner: "对方已屏蔽你，无法发送消息。",
  unblock: "解除屏蔽",
  loadMoreOlder: "加载更早消息",
  loading: "加载中…",
  retry: "重试",
  noticeConfirmedSubtitle: "查看活动安排",
  noticeCancelledSubtitle: "查看记录",
  noticeReminderSubtitle: "仅发起人",
  noticeUnformedSubtitle: "查看记录",
  noticeRemovedSubtitle: "无法查看活动群",
  noticeOpenActivity: "打开活动页",
  noticeBack: "返回通知",
  noticeReadFailure: "通知无法打开，可能已不存在。",
  noticeConfirmedTitle: "这场散步，确认成行",
  noticeCancelledTitle: "活动已取消",
  noticeUnformedTitle: "这场活动未成行",
  noticeReminderTitle: "记得确认成行",
  noticeRemovedTitle: "你已被移出这场活动",
  noticeConfirmedLead: "发起人已确认「{title}」。",
  noticeConfirmedDetail: "活动已停止招募。出发前，请再核对活动页。",
  noticeCancelledLead: "发起人已取消「{title}」。",
  noticeCancelledDetail: "不用前往主地点。",
  noticeUnformedLead: "「{title}」到开始仍未确认成行。",
  noticeUnformedDetail: "活动不会进行了。",
  noticeReminderLead: "「{title}」还在等待你确认成行。",
  noticeReminderDetail: "到开始时仍未确认，活动会记为未成行。",
  noticeRemovedLead: "「{title}」",
  noticeRemovedDetail: "已无法查看活动群。",
  noticeReadAction: "标为已读",
  noticeReadAllDone: "已全部标为已读",
  verifyTitle: "验证邮箱",
  verifyPending: "正在验证邮箱…",
  verifySuccessTitle: "邮箱已验证",
  verifySuccessBody: "你的邮箱已验证，可以继续使用 GoMate。",
  verifyExpiredTitle: "验证链接已过期",
  verifyExpiredBody: "请回到 GoMate，在「我的」里重新发送验证邮件。",
  verifyInvalidTitle: "验证链接无效",
  verifyInvalidBody: "这个验证链接无法使用，请重新获取。",
  verifyMissingTitle: "缺少验证令牌",
  verifyMissingBody: "请从邮件中的链接打开此页面。",
  verifyBackLogin: "去登录",
  resetTitle: "重置密码",
  resetSubtitle: "请设置一个新的密码。",
  resetPasswordLabel: "新密码",
  resetPasswordPlaceholder: "至少 8 位",
  resetConfirmLabel: "确认新密码",
  resetConfirmPlaceholder: "再次输入新密码",
  resetSubmit: "重置密码",
  resetSubmitting: "提交中…",
  resetSuccessTitle: "密码已重置",
  resetSuccessBody: "请返回登录页使用新密码登录。",
  resetExpiredTitle: "重置链接已过期",
  resetExpiredBody: "请回到登录页重新获取重置邮件。",
  resetInvalidTitle: "重置链接无效",
  resetInvalidBody: "这个重置链接无法使用，请重新获取。",
  resetMissingTitle: "缺少重置令牌",
  resetMissingBody: "请从邮件中的链接打开此页面。",
  resetMismatch: "两次输入的密码不一致",
  resetTooShort: "密码至少需要 8 位",
  resetBackLogin: "返回登录",
  resetRequestAgain: "重新获取",
} as const;

export function groupAnnouncementLabel(host: string): string {
  return `当前群公告　/　${host}`;
}

export function directChatTitle(nickname: string): string {
  return `与${nickname}的私聊`;
}

export type NoticeCopyKind =
  "confirmed" | "cancelled" | "unformed" | "host_confirm_reminder" | "member_removed";

export function noticeRowTitle(kind: string): string {
  switch (kind) {
    case "confirmed":
      return "活动已确认成行";
    case "cancelled":
      return "活动已取消";
    case "unformed":
      return "活动未成行";
    case "host_confirm_reminder":
      return "提醒：确认是否成行";
    case "member_removed":
      return "你已被移出这场活动";
    default:
      return "正式通知";
  }
}

export function noticeRowSubtitle(kind: string): string {
  switch (kind) {
    case "confirmed":
      return PHASE2_COPY.noticeConfirmedSubtitle;
    case "host_confirm_reminder":
      return PHASE2_COPY.noticeReminderSubtitle;
    case "member_removed":
      return PHASE2_COPY.noticeRemovedSubtitle;
    default:
      return PHASE2_COPY.noticeCancelledSubtitle;
  }
}

export function noticeKindBadge(kind: string): string {
  switch (kind) {
    case "confirmed":
      return "成";
    case "cancelled":
      return "消";
    case "unformed":
      return "未";
    case "host_confirm_reminder":
      return "提";
    case "member_removed":
      return "移";
    default:
      return "通";
  }
}

export function noticeDetailTitle(kind: string): string {
  switch (kind) {
    case "confirmed":
      return PHASE2_COPY.noticeConfirmedTitle;
    case "cancelled":
      return PHASE2_COPY.noticeCancelledTitle;
    case "unformed":
      return PHASE2_COPY.noticeUnformedTitle;
    case "host_confirm_reminder":
      return PHASE2_COPY.noticeReminderTitle;
    case "member_removed":
      return PHASE2_COPY.noticeRemovedTitle;
    default:
      return "正式通知";
  }
}

export function noticeDetailLead(kind: string, title: string): string {
  switch (kind) {
    case "confirmed":
      return actionCopy(PHASE2_COPY.noticeConfirmedLead, { title });
    case "cancelled":
      return actionCopy(PHASE2_COPY.noticeCancelledLead, { title });
    case "unformed":
      return actionCopy(PHASE2_COPY.noticeUnformedLead, { title });
    case "host_confirm_reminder":
      return actionCopy(PHASE2_COPY.noticeReminderLead, { title });
    case "member_removed":
      return actionCopy(PHASE2_COPY.noticeRemovedLead, { title });
    default:
      return title;
  }
}

export function noticeDetailBody(kind: string): string {
  switch (kind) {
    case "confirmed":
      return PHASE2_COPY.noticeConfirmedDetail;
    case "cancelled":
      return PHASE2_COPY.noticeCancelledDetail;
    case "unformed":
      return PHASE2_COPY.noticeUnformedDetail;
    case "host_confirm_reminder":
      return PHASE2_COPY.noticeReminderDetail;
    case "member_removed":
      return PHASE2_COPY.noticeRemovedDetail;
    default:
      return "";
  }
}

/** Places tab search and filters (#65). */
export const PLACE_COPY = {
  searchPlaceholder: "搜索地点名称、地址或关键词",
  clearSearch: "清除搜索",
  openOnly: "有活动可加入",
  clearFilters: "清除",
  tagsOpen: "🏷 标签",
  tagSheetTitle: "按标签找地点",
  tagSheetSubtitle: "选中的标签都会满足。",
  tagSheetApply: "用这些标签看看",
  tagSheetCancel: "取消",
  tagSheetReset: "重置",
  filteredEmptyTitle: "没有找到符合条件的地点",
  filteredEmptyBody: "换个关键词，或清除筛选再试试",
  clearConditions: "清除条件",
  suitablePrefix: "适合 ",
  resultCountAll: "共",
  resultCountFiltered: "找到",
  resultCountMore: "已显示",
} as const;

/** Share poster (task #63): entries, preview dialog, actions and fixed print copy. */
export const POSTER_COPY = {
  entry: "生成海报",
  placeShare: "分享地点 ↗",
  placeShareTitle: "分享地点",
  placeShareBody: "分享公开地点页的链接。链接不含群聊或成员名单。",
  placeShareCopy: "复制地点链接",
  placeShareCopied: "地点链接已复制",
  placeShareCopyFailed: "复制失败，请手动复制链接",
  dialogTitle: "分享海报",
  loading: "正在生成海报…",
  saveWeb: "下载图片",
  saveNative: "保存图片",
  copy: "复制图片",
  share: "系统分享",
  close: "完成",
  retry: "重试",
  errorTitle: "海报暂时没画出来",
  errorGeneric: "海报生成失败，请重试",
  errorLinkTooLong: "链接太长，暂时画不成海报",
  saved: "已保存图片",
  downloaded: "已开始下载图片",
  saveFailed: "保存失败，请重试",
  copied: "已复制图片",
  copyFailed: "复制失败，请重试",
  shared: "已打开系统分享",
  shareFailed: "分享没成功，可以保存图片再发",
  unavailable: "当前设备暂不支持这个操作",
  qrTooLong: "链接太长，暂时画不成海报",
  qrTooDense: "链接太长，暂时画不成海报",
  urlTooLong: "链接太长，暂时画不成海报",
  renderFailed: "海报生成失败，请重试",
  brand: "GoMate",
  issuePrefix: "周末号外",
  placeBadge: "地点",
  typeTagPlace: "地点",
  hostPrefix: "发起人",
  locationPrefix: "地点 · ",
  addressPrefix: "地址 · ",
  suitablePrefix: "适合 ",
  activitiesSuffix: " 个活动可加入",
  noActivities: "暂无活动，先去踩个点",
  qrHintActivity: "长按扫码，一起去",
  qrHintPlace: "长按扫码，看看这儿",
  signLine1: "GoMate · 把周末想出去走走的人",
  signLine2: "凑到一起",
  footerLeft: "周末号外 · GoMate",
  footerRight: "把周末想出去走走的人凑到一起",
} as const;
