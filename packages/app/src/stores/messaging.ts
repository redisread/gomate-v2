import { ApiError } from "@gomate/api-client";
import { signal } from "nsh";
import {
  askHost,
  getActivity,
  getConversation,
  getNotice,
  getUnread,
  listConversations,
  listMessages,
  listNotices,
  markAllNoticesRead,
  markConversationRead,
  markNoticeRead,
  sendMessage,
  unblockUser,
  updateConversationAnnouncement,
  type ConversationListPage,
  type ConversationListParams,
  type MessagePageParams,
  type NoticeListParams,
  type SendMessageInput,
} from "../app/api";
import { newRequestKey } from "../core/activity-form";
import {
  loadAskHostWithLocal,
  loadConversationWithLocal,
  loadConversationsWithLocal,
  loadMoreNoticesWithLocal,
  loadNoticeWithLocal,
  loadNoticesWithLocal,
  loadOlderMessagesWithLocal,
  LocalLifecycle,
  refreshConversationQuietWithLocal,
  refreshConversationsFullWithLocal,
  refreshConversationsQuietWithLocal,
  refreshNoticesQuietWithLocal,
  reloadConversationWithLocal,
  type ConversationLocalView,
  type LocalLifecycleOptions,
  type NoticesLocalView,
  type StateSignal,
} from "../local/local-lifecycle";
import { LocalStoreClient, type LocalStoreHost, type OutboxItem } from "../local-store";
import { errorMessage, PHASE2_COPY } from "../core/messages";
import { routeToPath, type Route, type RouteInput } from "../navigation/routes";
import type { ActivityDetail, Conversation, Message, Notice, Unread } from "../core/types";
import { createRequestSequence } from "./sequence";

const DEFAULT_PAGE_LIMIT = 20;

export interface MessagingSession {
  id: string;
}

export interface MessagingApi {
  getUnread: () => Promise<Unread>;
  listConversations: (params?: ConversationListParams) => Promise<ConversationListPage>;
  getConversation: (id: string) => Promise<Conversation>;
  listMessages: (
    conversationId: string,
    params?: MessagePageParams,
  ) => Promise<{
    items: Message[];
    next_cursor: string | null;
  }>;
  sendMessage: (
    conversationId: string,
    input: SendMessageInput,
  ) => Promise<{ message: Message; replayed: boolean }>;
  updateConversationAnnouncement: (id: string, body: string | null) => Promise<Conversation>;
  unblockUser: (userId: string) => Promise<void>;
  listNotices: (params?: NoticeListParams) => Promise<{
    items: Notice[];
    next_cursor: string | null;
    unread_count: number;
  }>;
  getNotice: (id: string) => Promise<Notice>;
  markNoticeRead: (id: string) => Promise<{ id: string; read_at: string | null }>;
  markAllNoticesRead: () => Promise<number>;
  markConversationRead: (
    id: string,
    lastReadMessageId: string,
    joinNo?: number | null,
  ) => Promise<{ last_read_message_id: string | null; unread_count: number }>;
  askHost: (
    activityId: string,
    opKey: string,
    body: string,
  ) => Promise<{ conversation_id: string }>;
  getActivity: (id: string) => Promise<ActivityDetail>;
}

export interface MessagingStoreOptions {
  session: StateSignal<MessagingSession | null>;
  route: () => Route;
  navigate: (route: RouteInput) => void;
  errorText: (error: unknown) => string;
  localStoreHost?: LocalStoreHost | null;
  networkOnline?: () => boolean;
  now?: () => number;
  pageLimit?: number;
  api?: Partial<MessagingApi>;
  /** Inject a lifecycle in tests or a host that owns its lifecycle elsewhere. */
  localLifecycle?: LocalLifecycle;
  /** Creates the lifecycle and receives the store's outbox/cache bindings. */
  createLocalLifecycle?: (options: LocalLifecycleOptions) => LocalLifecycle;
  untracked?: <T>(fn: () => T) => T;
}

function defaultApi(): MessagingApi {
  return {
    getUnread,
    listConversations,
    getConversation,
    listMessages,
    sendMessage,
    updateConversationAnnouncement,
    unblockUser,
    listNotices,
    getNotice,
    markNoticeRead,
    markAllNoticesRead,
    markConversationRead,
    askHost,
    getActivity,
  };
}

export type MessagingStore = ReturnType<typeof createMessagingStore>;

export function createMessagingStore(options: MessagingStoreOptions) {
  const api = { ...defaultApi(), ...options.api };
  const pageLimit = options.pageLimit ?? DEFAULT_PAGE_LIMIT;

  const unread = signal<Unread>({ total: 0, direct: 0, activity_group: 0, notices: 0 });
  const conversations = signal<Conversation[]>([]);
  const conversationsCursor = signal<string | null>(null);
  const conversationsLoading = signal(false);
  const conversationsLoadingMore = signal(false);
  const conversationsError = signal<string | null>(null);

  const conversation = signal<Conversation | null>(null);
  const conversationLoading = signal(false);
  const conversationError = signal<string | null>(null);
  const conversationAccessLost = signal(false);
  const conversationLostKind = signal<"activity_group" | "direct" | null>(null);
  const conversationLostActivityId = signal<string | null>(null);

  const messages = signal<Message[]>([]);
  const messagesCursor = signal<string | null>(null);
  const messagesLoading = signal(false);
  const messagesLoadingOlder = signal(false);
  const messagesError = signal<string | null>(null);

  const directContextId = signal<string | null>(null);
  const directContextActivity = signal<ActivityDetail | null>(null);
  const composerText = signal("");
  const sendBusy = signal(false);
  const sendError = signal<string | null>(null);
  const failedSend = signal<{ opKey: string; body: string; message: string } | null>(null);
  const outboxItems = signal<OutboxItem[]>([]);

  const announcementEditorOpen = signal(false);
  const announcementDraft = signal("");
  const announcementBusy = signal(false);
  const announcementError = signal<string | null>(null);
  const withdrawDialogOpen = signal(false);

  const notices = signal<Notice[]>([]);
  const noticesCursor = signal<string | null>(null);
  const noticesLoading = signal(false);
  const noticesLoadingMore = signal(false);
  const noticesError = signal<string | null>(null);
  const noticesUnreadCount = signal(0);
  const noticesFilter = signal<"all" | "unread">("all");
  const noticesReadAllDone = signal(false);

  const noticeDetail = signal<Notice | null>(null);
  const noticeActivity = signal<ActivityDetail | null>(null);
  const noticeLoading = signal(false);
  const noticeError = signal<string | null>(null);

  const askActivity = signal<ActivityDetail | null>(null);
  const askActivityLoading = signal(false);
  const askActivityError = signal<string | null>(null);
  const askBody = signal("");
  const askBusy = signal(false);
  const askError = signal<string | null>(null);
  const askFailed = signal<{ opKey: string; body: string } | null>(null);

  const conversationsSequence = createRequestSequence();
  const conversationSequence = createRequestSequence();
  const messagesSequence = createRequestSequence();
  const directContextSequence = createRequestSequence();
  const noticesSequence = createRequestSequence();
  const noticeSequence = createRequestSequence();
  const askSequence = createRequestSequence();
  const unreadSequence = createRequestSequence();
  let conversationsSeq = 0;
  let conversationSeq = 0;
  let messagesSeq = 0;
  let directContextSeq = 0;
  let noticesSeq = 0;
  let noticeSeq = 0;
  let askSeq = 0;
  let unreadSeq = 0;
  let directContextRequested: string | null = null;
  let pollingForeground = false;
  let localLifecycle!: LocalLifecycle;

  function nextConversationsSeq(): number {
    conversationsSeq = conversationsSequence.next();
    return conversationsSeq;
  }

  function nextConversationSeq(): number {
    conversationSeq = conversationSequence.next();
    return conversationSeq;
  }

  function nextMessagesSeq(): number {
    messagesSeq = messagesSequence.next();
    return messagesSeq;
  }

  function nextDirectContextSeq(): number {
    directContextSeq = directContextSequence.next();
    return directContextSeq;
  }

  function nextNoticesSeq(): number {
    noticesSeq = noticesSequence.next();
    return noticesSeq;
  }

  function nextNoticeSeq(): number {
    noticeSeq = noticeSequence.next();
    return noticeSeq;
  }

  function nextAskSeq(): number {
    askSeq = askSequence.next();
    return askSeq;
  }

  function nextUnreadSeq(): number {
    unreadSeq = unreadSequence.next();
    return unreadSeq;
  }

  function login(next: string = routeToPath(options.route())): void {
    options.session.set(null);
    options.navigate({ name: "login", next, mode: "sign-in" });
  }

  function onConversationUnauthenticated(): void {
    login();
  }

  function setNoticesUnread(count: number): void {
    noticesUnreadCount.set(count);
    const current = unread();
    unread.set({
      ...current,
      notices: count,
      total: current.direct + current.activity_group + count,
    });
  }

  function ensureDirectContext(conv: Conversation, items: Message[]): void {
    if (conv.kind !== "direct") {
      directContextId.set(null);
      directContextActivity.set(null);
      directContextRequested = null;
      return;
    }
    let context: string | null = null;
    for (const item of items) {
      if (item.kind === "dm_request" && item.context_activity_id) {
        context = item.context_activity_id;
        break;
      }
      if (item.context_activity_id) context = item.context_activity_id;
    }
    if (context === null) {
      directContextId.set(null);
      directContextActivity.set(null);
      directContextRequested = null;
      return;
    }
    if (directContextRequested === context) return;
    directContextRequested = context;
    directContextId.set(context);
    directContextActivity.set(null);
    const seq = nextDirectContextSeq();
    void api
      .getActivity(context)
      .then((activity) => {
        if (directContextSequence.isCurrent(seq) && directContextId() === context) {
          directContextActivity.set(activity);
        }
      })
      .catch(() => undefined);
  }

  function resetConversationTransient(): void {
    composerText.set("");
    sendBusy.set(false);
    sendError.set(null);
    failedSend.set(null);
    announcementEditorOpen.set(false);
    announcementDraft.set("");
    announcementBusy.set(false);
    announcementError.set(null);
    withdrawDialogOpen.set(false);
    directContextId.set(null);
    directContextActivity.set(null);
    directContextRequested = null;
    directContextSequence.reset();
  }

  function markConversationGone(id: string): void {
    const previous = conversation();
    const listed = conversations().find((item) => item.id === id) ?? null;
    conversationLostKind.set(previous?.kind ?? listed?.kind ?? null);
    conversationLostActivityId.set(previous?.activity_id ?? listed?.activity_id ?? null);
    conversationAccessLost.set(true);
    conversationError.set(null);
    conversation.set(null);
    messages.set([]);
    messagesCursor.set(null);
    messagesLoading.set(false);
    messagesLoadingOlder.set(false);
    messagesError.set(null);
    composerText.set("");
    sendBusy.set(false);
    sendError.set(null);
    failedSend.set(null);
    announcementEditorOpen.set(false);
    withdrawDialogOpen.set(false);
    conversations.set(conversations().filter((item) => item.id !== id));
    localLifecycle.forgetConversation(id);
    void refreshUnread();
  }

  function handleConversationError(id: string, error: unknown): void {
    if (error instanceof ApiError && error.code === "unauthenticated") {
      login();
      return;
    }
    if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
      markConversationGone(id);
      return;
    }
    conversationError.set(options.errorText(error));
  }

  const conversationLocalView: ConversationLocalView = {
    route: options.route,
    conversation,
    messages,
    conversationLoading,
    conversationError,
    conversationAccessLost,
    messagesLoading,
    messagesLoadingOlder,
    messagesError,
    messagesCursor,
    ensureDirectContext,
    advanceRead: (conv, lastMessageId) => {
      void advanceRead(conv, lastMessageId);
    },
    markConversationGone,
    handleConversationError,
    onUnauthenticated: onConversationUnauthenticated,
  };

  const noticesLocalView: NoticesLocalView = {
    notices,
    noticesCursor,
    noticesLoading,
    noticesLoadingMore,
    noticesError,
    noticesUnreadCount,
    unread,
  };

  async function refreshUnread(): Promise<void> {
    if (options.session() === null) return;
    const seq = nextUnreadSeq();
    try {
      const value = await api.getUnread();
      if (!unreadSequence.isCurrent(seq) || options.session() === null) return;
      unread.set(value);
    } catch {
      // The badge is best effort. The page stays usable offline.
    }
  }

  async function loadConversations(reset: boolean): Promise<void> {
    if (options.session() === null) return;
    if (reset) {
      const seq = nextConversationsSeq();
      conversationsLoading.set(true);
      conversationsError.set(null);
      conversationsCursor.set(null);
      const client = await localClientForSession();
      if (!conversationsSequence.isCurrent(seq)) return;
      if (client !== null) {
        await loadConversationsWithLocal(client, {
          route: options.route,
          items: conversations,
          cursor: conversationsCursor,
          loading: conversationsLoading,
          loadingMore: conversationsLoadingMore,
          error: conversationsError,
          isCurrent: () => conversationsSequence.isCurrent(seq),
        });
        return;
      }
      try {
        const page = await api.listConversations({ limit: pageLimit });
        if (!conversationsSequence.isCurrent(seq)) return;
        conversations.set(page.items);
        conversationsCursor.set(page.next_cursor);
      } catch (error) {
        if (conversationsSequence.isCurrent(seq)) conversationsError.set(options.errorText(error));
      } finally {
        if (conversationsSequence.isCurrent(seq)) conversationsLoading.set(false);
      }
      return;
    }
    if (conversationsLoading() || conversationsLoadingMore() || conversationsCursor() === null)
      return;
    const seq = conversationsSeq;
    conversationsLoadingMore.set(true);
    conversationsError.set(null);
    try {
      const page = await api.listConversations({
        cursor: conversationsCursor(),
        limit: pageLimit,
      });
      if (!conversationsSequence.isCurrent(seq)) return;
      const seen = new Set(conversations().map((item) => item.id));
      conversations.set([...conversations(), ...page.items.filter((item) => !seen.has(item.id))]);
      conversationsCursor.set(page.next_cursor);
    } catch (error) {
      if (conversationsSequence.isCurrent(seq)) conversationsError.set(options.errorText(error));
    } finally {
      if (conversationsSequence.isCurrent(seq)) conversationsLoadingMore.set(false);
    }
  }

  async function refreshConversationsQuiet(): Promise<void> {
    const seq = conversationsSeq;
    const client = await localClientForSession();
    try {
      if (client !== null) {
        await refreshConversationsQuietWithLocal(client, {
          route: options.route,
          items: conversations,
          cursor: conversationsCursor,
          isCurrent: () => conversationsSequence.isCurrent(seq),
        });
        return;
      }
      const page = await api.listConversations({ limit: pageLimit });
      const name = options.route().name;
      if (
        !conversationsSequence.isCurrent(seq) ||
        (name !== "messages" && name !== "conversation" && name !== "notices" && name !== "notice")
      )
        return;
      const firstIds = new Set(page.items.map((item) => item.id));
      const rest =
        conversationsCursor() === null
          ? []
          : conversations().filter((item) => !firstIds.has(item.id));
      conversations.set([...page.items, ...rest]);
      if (conversationsCursor() === null) conversationsCursor.set(page.next_cursor);
    } catch {
      // Foreground refresh keeps the last good list.
    }
  }

  async function refreshConversationsFullQuiet(): Promise<void> {
    if (options.session() === null) return;
    const seq = conversationsSeq;
    const client = await localClientForSession();
    if (client === null || !localLifecycle.isCurrent(client)) return;
    await refreshConversationsFullWithLocal(client, {
      route: options.route,
      items: conversations,
      cursor: conversationsCursor,
      isCurrent: () => conversationsSequence.isCurrent(seq) && localLifecycle.isCurrent(client),
      isClientCurrent: () => localLifecycle.isCurrent(client),
      markConversationGone,
      refreshOutbox: (outboxClient) => localLifecycle.refreshOutbox(outboxClient),
    });
  }

  function ensureConversationsForPane(): void {
    if (options.session() !== null && conversations().length === 0 && !conversationsLoading())
      void loadConversations(true);
  }

  async function advanceRead(conv: Conversation, lastMessageId: string): Promise<void> {
    if (conv.last_read_message_id === lastMessageId) return;
    const joinNo = conv.kind === "activity_group" ? (conv.membership?.join_no ?? null) : null;
    try {
      const result = await api.markConversationRead(conv.id, lastMessageId, joinNo);
      const readId = result.last_read_message_id ?? lastMessageId;
      const current = conversation();
      if (current && current.id === conv.id) {
        conversation.set({
          ...current,
          last_read_message_id: readId,
          unread_count: result.unread_count,
          first_unread_message_id: result.unread_count > 0 ? current.first_unread_message_id : null,
        });
      }
      conversations.set(
        conversations().map((item) =>
          item.id === conv.id
            ? { ...item, last_read_message_id: readId, unread_count: result.unread_count }
            : item,
        ),
      );
      localLifecycle.cacheReadConversation(
        conversation()?.id === conv.id ? conversation()! : conv,
        readId,
        result.unread_count,
      );
      void refreshUnread();
    } catch (error) {
      if (error instanceof ApiError && error.code === "stale_membership") {
        await reloadConversationFresh(conv.id);
      } else if (
        error instanceof ApiError &&
        (error.status === 404 || error.code === "not_found")
      ) {
        markConversationGone(conv.id);
      }
    }
  }

  async function loadMessagesFirst(conv: Conversation, cseq: number, mseq: number): Promise<void> {
    messagesLoading.set(true);
    messagesError.set(null);
    try {
      const page = await api.listMessages(conv.id, { limit: 30 });
      if (!conversationSequence.isCurrent(cseq) || !messagesSequence.isCurrent(mseq)) return;
      messages.set(page.items);
      messagesCursor.set(page.next_cursor);
      messagesLoading.set(false);
      ensureDirectContext(conv, page.items);
      const latest = page.items.length > 0 ? page.items[page.items.length - 1] : null;
      if (latest) void advanceRead(conv, latest.id);
    } catch (error) {
      if (!conversationSequence.isCurrent(cseq) || !messagesSequence.isCurrent(mseq)) return;
      messagesLoading.set(false);
      if (error instanceof ApiError && error.code === "unauthenticated") {
        login();
        return;
      }
      if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
        markConversationGone(conv.id);
        return;
      }
      messagesError.set(options.errorText(error));
    }
  }

  async function reloadConversationFresh(id: string): Promise<void> {
    if (options.session() === null) return;
    const seq = nextConversationSeq();
    const mseq = nextMessagesSeq();
    const client = await localClientForSession();
    if (!conversationSequence.isCurrent(seq)) return;
    if (client !== null) {
      await reloadConversationWithLocal(
        client,
        id,
        conversationLocalView,
        () => conversationSequence.isCurrent(seq),
        () => messagesSequence.isCurrent(mseq),
      );
      return;
    }
    try {
      const fresh = await api.getConversation(id);
      if (!conversationSequence.isCurrent(seq)) return;
      conversation.set(fresh);
      conversationError.set(null);
      conversationAccessLost.set(false);
      await loadMessagesFirst(fresh, seq, mseq);
    } catch (error) {
      if (!conversationSequence.isCurrent(seq)) return;
      if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
        markConversationGone(id);
      } else if (error instanceof ApiError && error.code === "stale_membership") {
        try {
          const again = await api.getConversation(id);
          if (conversationSequence.isCurrent(seq)) {
            conversation.set(again);
            await loadMessagesFirst(again, seq, mseq);
          }
        } catch (retryError) {
          if (conversationSequence.isCurrent(seq)) handleConversationError(id, retryError);
        }
      } else {
        handleConversationError(id, error);
      }
    }
  }

  async function loadConversation(id: string): Promise<void> {
    if (options.session() === null) return;
    const seq = nextConversationSeq();
    const mseq = nextMessagesSeq();
    conversation.set(null);
    messages.set([]);
    messagesCursor.set(null);
    conversationLoading.set(true);
    conversationError.set(null);
    conversationAccessLost.set(false);
    conversationLostKind.set(null);
    conversationLostActivityId.set(null);
    messagesError.set(null);
    messagesLoading.set(false);
    messagesLoadingOlder.set(false);
    resetConversationTransient();
    const client = await localClientForSession();
    if (!conversationSequence.isCurrent(seq)) return;
    if (client !== null) {
      await loadConversationWithLocal(
        client,
        id,
        conversationLocalView,
        () => conversationSequence.isCurrent(seq),
        () => messagesSequence.isCurrent(mseq),
      );
      return;
    }
    try {
      const fresh = await api.getConversation(id);
      if (!conversationSequence.isCurrent(seq)) return;
      conversation.set(fresh);
      conversationLoading.set(false);
      await loadMessagesFirst(fresh, seq, mseq);
    } catch (error) {
      if (!conversationSequence.isCurrent(seq)) return;
      conversationLoading.set(false);
      handleConversationError(id, error);
    }
  }

  async function loadOlderMessages(): Promise<void> {
    const conv = conversation();
    const cursor = messagesCursor();
    if (!conv || cursor === null || messagesLoading() || messagesLoadingOlder()) return;
    const seq = conversationSeq;
    const mseq = messagesSeq;
    messagesLoadingOlder.set(true);
    messagesError.set(null);
    const client = await localClientForSession();
    if (!conversationSequence.isCurrent(seq) || !messagesSequence.isCurrent(mseq)) return;
    if (client !== null) {
      await loadOlderMessagesWithLocal(
        client,
        conv.id,
        cursor,
        conversationLocalView,
        () => conversationSequence.isCurrent(seq) && messagesSequence.isCurrent(mseq),
      );
      return;
    }
    try {
      const page = await api.listMessages(conv.id, { before: cursor, limit: 30 });
      if (!conversationSequence.isCurrent(seq) || !messagesSequence.isCurrent(mseq)) return;
      const seen = new Set(messages().map((item) => item.id));
      messages.set([...page.items.filter((item) => !seen.has(item.id)), ...messages()]);
      messagesCursor.set(page.next_cursor);
    } catch (error) {
      if (!conversationSequence.isCurrent(seq) || !messagesSequence.isCurrent(mseq)) return;
      if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
        markConversationGone(conv.id);
      } else {
        messagesError.set(options.errorText(error));
      }
    } finally {
      if (conversationSequence.isCurrent(seq) && messagesSequence.isCurrent(mseq)) {
        messagesLoadingOlder.set(false);
      }
    }
  }

  async function refreshConversationQuiet(id: string): Promise<void> {
    const seq = conversationSeq;
    const mseq = messagesSeq;
    const client = await localClientForSession();
    if (!conversationSequence.isCurrent(seq) || !messagesSequence.isCurrent(mseq)) return;
    if (client !== null) {
      await refreshConversationQuietWithLocal(
        client,
        id,
        conversationLocalView,
        () => conversationSequence.isCurrent(seq) && messagesSequence.isCurrent(mseq),
      );
      return;
    }
    try {
      const fresh = await api.getConversation(id);
      if (!conversationSequence.isCurrent(seq) || !messagesSequence.isCurrent(mseq)) return;
      const cur = options.route();
      if (cur.name !== "conversation" || cur.id !== id) return;
      conversation.set(fresh);
      const current = messages();
      const latest = current.length > 0 ? current[current.length - 1] : null;
      if (latest === null) {
        await loadMessagesFirst(fresh, seq, mseq);
        return;
      }
      const appended: Message[] = [];
      let after: string | null = latest.id;
      let guard = 0;
      while (after !== null && guard < 10) {
        guard++;
        const page = await api.listMessages(id, { after, limit: 50 });
        if (!conversationSequence.isCurrent(seq) || !messagesSequence.isCurrent(mseq)) return;
        if (page.items.length > 0) appended.push(...page.items);
        if (page.next_cursor === null || page.items.length === 0) break;
        after = page.next_cursor;
      }
      if (appended.length > 0) {
        const seen = new Set(current.map((item) => item.id));
        const merged = [...current, ...appended.filter((item) => !seen.has(item.id))];
        messages.set(merged);
        ensureDirectContext(fresh, merged);
        const last = merged.length > 0 ? merged[merged.length - 1] : null;
        if (last) void advanceRead(fresh, last.id);
      }
    } catch (error) {
      if (!conversationSequence.isCurrent(seq) || !messagesSequence.isCurrent(mseq)) return;
      if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
        if (options.route().name === "conversation") markConversationGone(id);
      }
    }
  }

  function directAwaitingReply(conv: Conversation): boolean {
    if (conv.kind !== "direct" || conv.can_send || conv.blocked_by_me || conv.blocked_me)
      return false;
    const me = options.session()?.id ?? null;
    if (me === null) return false;
    const request =
      messages().find((item) => item.kind === "dm_request" && item.sender?.user_id === me) ?? null;
    if (request === null) return false;
    const peerId = conv.peer?.user_id ?? null;
    const replied = messages().some((item) => {
      if (item.kind === "dm_request") return false;
      if (item.sender?.user_id === me) return false;
      return peerId === null || item.sender?.user_id === peerId;
    });
    return !replied;
  }

  function canCompose(conv: Conversation | null): boolean {
    if (!conv) return false;
    if (conv.kind === "activity_group") return conv.can_send && !conv.read_only;
    if (conv.blocked_by_me || conv.blocked_me) return false;
    if (directAwaitingReply(conv)) return false;
    return conv.can_send;
  }

  async function deliverMessage(opKey: string, body: string): Promise<void> {
    const conv = conversation();
    if (!conv) return;
    const id = conv.id;
    const seq = conversationSeq;
    sendBusy.set(true);
    sendError.set(null);
    try {
      const result = await api.sendMessage(id, {
        op_key: opKey,
        body,
        context_activity_id: null,
      });
      if (!conversationSequence.isCurrent(seq) || conversation()?.id !== id) {
        sendBusy.set(false);
        return;
      }
      const current = messages();
      if (!current.some((item) => item.id === result.message.id))
        messages.set([...current, result.message]);
      if (composerText().trim() === body) composerText.set("");
      failedSend.set(null);
      sendBusy.set(false);
      const freshConv = conversation();
      if (freshConv) {
        const preview = {
          id: result.message.id,
          kind: result.message.kind,
          preview: result.message.body ?? "",
          sender_nickname: result.message.sender?.nickname ?? null,
          created_at: result.message.created_at,
        };
        conversation.set({ ...freshConv, last_message: preview });
        conversations.set(
          conversations().map((item) =>
            item.id === id ? { ...item, last_message: preview } : item,
          ),
        );
      }
      void refreshUnread();
    } catch (error) {
      if (!conversationSequence.isCurrent(seq) || conversation()?.id !== id) {
        sendBusy.set(false);
        return;
      }
      sendBusy.set(false);
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          login();
          return;
        }
        if (
          error.code === "stale_membership" ||
          error.code === "group_read_only" ||
          error.code === "blocked" ||
          error.code === "awaiting_reply" ||
          error.code === "dm_request_required"
        ) {
          sendError.set(errorMessage(error.code));
          await reloadConversationFresh(id);
          return;
        }
        if (error.code === "op_key_conflict") {
          failedSend.set(null);
          sendError.set(errorMessage(error.code));
          return;
        }
        if (error.status >= 500) {
          failedSend.set({ opKey, body, message: errorMessage(error.code) });
          sendError.set(PHASE2_COPY.sendFailedTitle);
          return;
        }
        sendError.set(errorMessage(error.code));
        return;
      }
      failedSend.set({ opKey, body, message: options.errorText(error) });
      sendError.set(PHASE2_COPY.sendFailedTitle);
    }
  }

  function submitMessage(): void {
    if (sendBusy()) return;
    const conv = conversation();
    if (!conv || !canCompose(conv)) return;
    const body = composerText().trim();
    if (body.length === 0) return;
    if (body.length > 2000) {
      sendError.set("消息最长 2000 字");
      return;
    }
    const client = localLifecycle.current();
    if (client !== null) {
      void submitMessageViaOutbox(client, conv.id, body);
      return;
    }
    const pending = failedSend();
    if (pending && pending.body === body) {
      void deliverMessage(pending.opKey, pending.body);
      return;
    }
    failedSend.set(null);
    void deliverMessage(newRequestKey(), body);
  }

  async function submitMessageViaOutbox(
    client: LocalStoreClient,
    conversationId: string,
    body: string,
  ): Promise<void> {
    sendError.set(null);
    failedSend.set(null);
    try {
      await localLifecycle.submitMessage(client, conversationId, body, () => {
        if (composerText().trim() === body) composerText.set("");
      });
    } catch (error) {
      sendError.set(options.errorText(error));
    }
  }

  async function retryOutbox(item: OutboxItem): Promise<void> {
    await localLifecycle.retryOutbox(item);
  }

  async function discardOutbox(item: OutboxItem): Promise<void> {
    await localLifecycle.discardOutbox(item);
  }

  function retryFailedSend(): void {
    const pending = failedSend();
    if (!pending || sendBusy()) return;
    void deliverMessage(pending.opKey, pending.body);
  }

  function openAnnouncementEditor(): void {
    const conv = conversation();
    if (!conv || conv.kind !== "activity_group" || !conv.can_change_announcement) return;
    announcementDraft.set(conv.announcement?.body ?? "");
    announcementError.set(null);
    announcementEditorOpen.set(true);
  }

  function closeAnnouncementEditor(): void {
    if (announcementBusy()) return;
    announcementEditorOpen.set(false);
    announcementError.set(null);
    withdrawDialogOpen.set(false);
  }

  async function saveAnnouncement(): Promise<void> {
    const conv = conversation();
    if (!conv || announcementBusy()) return;
    const body = announcementDraft().trim();
    if (body.length === 0 || body.length > 500) {
      announcementError.set(PHASE2_COPY.announcementEmptyError);
      return;
    }
    announcementBusy.set(true);
    announcementError.set(null);
    try {
      const updated = await api.updateConversationAnnouncement(conv.id, body);
      const current = conversation();
      if (current && current.id === conv.id) conversation.set(updated);
      announcementEditorOpen.set(false);
      await reloadConversationFresh(conv.id);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          login();
          return;
        }
        if (error.code === "group_read_only") {
          announcementEditorOpen.set(false);
          await reloadConversationFresh(conv.id);
          return;
        }
        if (error.code === "validation_failed") {
          announcementError.set(PHASE2_COPY.announcementEmptyError);
          return;
        }
        announcementError.set(errorMessage(error.code));
        return;
      }
      announcementError.set("网络异常，请稍后重试");
    } finally {
      announcementBusy.set(false);
    }
  }

  function askWithdrawAnnouncement(): void {
    if (announcementBusy() || !conversation()?.announcement) return;
    announcementError.set(null);
    withdrawDialogOpen.set(true);
  }

  async function confirmWithdrawAnnouncement(): Promise<void> {
    const conv = conversation();
    if (!conv || announcementBusy()) return;
    announcementBusy.set(true);
    announcementError.set(null);
    try {
      const updated = await api.updateConversationAnnouncement(conv.id, null);
      const current = conversation();
      if (current && current.id === conv.id) conversation.set(updated);
      withdrawDialogOpen.set(false);
      announcementEditorOpen.set(false);
      await reloadConversationFresh(conv.id);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          login();
          return;
        }
        if (error.code === "group_read_only") {
          withdrawDialogOpen.set(false);
          announcementEditorOpen.set(false);
          await reloadConversationFresh(conv.id);
          return;
        }
        announcementError.set(errorMessage(error.code));
        return;
      }
      announcementError.set("网络异常，请稍后重试");
    } finally {
      announcementBusy.set(false);
    }
  }

  async function unblockPeer(peerId: string): Promise<void> {
    const conv = conversation();
    try {
      await api.unblockUser(peerId);
      if (conv && conversation()?.id === conv.id) await reloadConversationFresh(conv.id);
      void refreshUnread();
    } catch (error) {
      if (error instanceof ApiError && error.code === "unauthenticated") {
        login();
        return;
      }
      sendError.set(error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试");
    }
  }

  async function loadNotices(reset: boolean): Promise<void> {
    if (options.session() === null) return;
    if (reset) {
      const seq = nextNoticesSeq();
      noticesLoading.set(true);
      noticesError.set(null);
      noticesReadAllDone.set(false);
      noticesCursor.set(null);
      const client = await localClientForSession();
      if (!noticesSequence.isCurrent(seq)) return;
      if (client !== null) {
        await loadNoticesWithLocal(client, noticesLocalView, () => noticesSequence.isCurrent(seq));
        return;
      }
      try {
        const page = await api.listNotices({ limit: pageLimit });
        if (!noticesSequence.isCurrent(seq)) return;
        notices.set(page.items);
        noticesCursor.set(page.next_cursor);
        setNoticesUnread(page.unread_count);
      } catch (error) {
        if (noticesSequence.isCurrent(seq)) noticesError.set(options.errorText(error));
      } finally {
        if (noticesSequence.isCurrent(seq)) noticesLoading.set(false);
      }
      return;
    }
    if (noticesLoading() || noticesLoadingMore() || noticesCursor() === null) return;
    const seq = noticesSeq;
    noticesLoadingMore.set(true);
    noticesError.set(null);
    const client = await localClientForSession();
    if (!noticesSequence.isCurrent(seq)) return;
    if (client !== null) {
      await loadMoreNoticesWithLocal(client, noticesCursor(), noticesLocalView, () =>
        noticesSequence.isCurrent(seq),
      );
      return;
    }
    try {
      const page = await api.listNotices({ cursor: noticesCursor(), limit: pageLimit });
      if (!noticesSequence.isCurrent(seq)) return;
      const seen = new Set(notices().map((item) => item.id));
      notices.set([...notices(), ...page.items.filter((item) => !seen.has(item.id))]);
      noticesCursor.set(page.next_cursor);
      setNoticesUnread(page.unread_count);
    } catch (error) {
      if (noticesSequence.isCurrent(seq)) noticesError.set(options.errorText(error));
    } finally {
      if (noticesSequence.isCurrent(seq)) noticesLoadingMore.set(false);
    }
  }

  async function refreshNoticesQuiet(): Promise<void> {
    const seq = noticesSeq;
    const client = await localClientForSession();
    if (!noticesSequence.isCurrent(seq)) return;
    if (client !== null) {
      await refreshNoticesQuietWithLocal(client, noticesLocalView, () =>
        noticesSequence.isCurrent(seq),
      );
      return;
    }
    try {
      const page = await api.listNotices({ limit: pageLimit });
      if (!noticesSequence.isCurrent(seq)) return;
      const firstIds = new Set(page.items.map((item) => item.id));
      const rest =
        noticesCursor() === null ? [] : notices().filter((item) => !firstIds.has(item.id));
      notices.set([...page.items, ...rest]);
      if (noticesCursor() === null) noticesCursor.set(page.next_cursor);
      setNoticesUnread(page.unread_count);
    } catch {
      // Foreground refresh keeps the last good notices.
    }
  }

  async function markNoticeReadById(item: Notice): Promise<void> {
    const wasUnread = item.read_at === null;
    const client = localLifecycle.current();
    try {
      const result = await api.markNoticeRead(item.id);
      const readAt = result.read_at ?? new Date().toISOString();
      await localLifecycle.cacheNoticeRead(client, item.id, readAt, () =>
        Math.max(0, noticesUnreadCount() - (wasUnread ? 1 : 0)),
      );
      const current = noticeDetail();
      if (current && current.id === item.id && current.read_at === null) {
        noticeDetail.set({ ...current, read_at: readAt });
      }
      notices.set(
        notices().map((entry) =>
          entry.id === item.id && entry.read_at === null ? { ...entry, read_at: readAt } : entry,
        ),
      );
      if (wasUnread) {
        const remaining = Math.max(0, noticesUnreadCount() - 1);
        setNoticesUnread(remaining);
      }
    } catch {
      // Keep the manual button available for a retry.
    }
  }

  async function loadNotice(id: string): Promise<void> {
    if (options.session() === null) return;
    const seq = nextNoticeSeq();
    noticeDetail.set(null);
    noticeActivity.set(null);
    noticeLoading.set(true);
    noticeError.set(null);
    const client = await localClientForSession();
    if (!noticeSequence.isCurrent(seq)) return;
    await loadNoticeWithLocal(client, id, {
      noticeDetail,
      noticeActivity,
      noticeLoading,
      noticeError,
      markNoticeReadById: (item) => {
        void markNoticeReadById(item);
      },
      isCurrent: () => noticeSequence.isCurrent(seq),
      onUnauthenticated: () => {
        login();
      },
    });
  }

  async function readAllNotices(): Promise<void> {
    if (options.session() === null) return;
    noticesError.set(null);
    const client = localLifecycle.current();
    try {
      await api.markAllNoticesRead();
      const now = new Date().toISOString();
      await localLifecycle.cacheAllNoticesRead(client, now);
      notices.set(
        notices().map((item) => (item.read_at === null ? { ...item, read_at: now } : item)),
      );
      const current = noticeDetail();
      if (current && current.read_at === null) noticeDetail.set({ ...current, read_at: now });
      setNoticesUnread(0);
      noticesReadAllDone.set(true);
    } catch (error) {
      noticesError.set(options.errorText(error));
    }
  }

  async function loadAskHost(activityId: string): Promise<void> {
    if (options.session() === null) return;
    const seq = nextAskSeq();
    askActivity.set(null);
    askActivityLoading.set(true);
    askActivityError.set(null);
    askBody.set("");
    askError.set(null);
    askBusy.set(false);
    askFailed.set(null);
    const client = await localClientForSession();
    if (!askSequence.isCurrent(seq)) return;
    await loadAskHostWithLocal(client, activityId, {
      askActivity,
      askActivityLoading,
      askActivityError,
      isCurrent: () => askSequence.isCurrent(seq),
      onUnauthenticated: () => {
        login(`/activities/${encodeURIComponent(activityId)}`);
      },
    });
  }

  async function submitAskHost(): Promise<void> {
    const cur = options.route();
    if (askActivityLoading() || askBusy()) return;
    if (cur.name !== "ask_host") return;
    const body = askBody().trim();
    if (body.length === 0) {
      askError.set("请先写下想确认的问题");
      return;
    }
    if (body.length > 2000) {
      askError.set("消息最长 2000 字");
      return;
    }
    const client = localLifecycle.current();
    if (client !== null) {
      askBusy.set(true);
      askError.set(null);
      try {
        await localLifecycle.submitAskHost(client, cur.activityId, body, () => {
          if (askBody().trim() === body) askBody.set("");
          askFailed.set(null);
        });
      } catch (error) {
        askError.set(options.errorText(error));
      } finally {
        askBusy.set(false);
      }
      return;
    }
    const pending = askFailed();
    const opKey = pending && pending.body === body ? pending.opKey : newRequestKey();
    askBusy.set(true);
    askError.set(null);
    try {
      const result = await api.askHost(cur.activityId, opKey, body);
      askBusy.set(false);
      askFailed.set(null);
      options.navigate({ name: "conversation", id: result.conversation_id });
    } catch (error) {
      askBusy.set(false);
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          login(`/activities/${encodeURIComponent(cur.activityId)}`);
          return;
        }
        if (error.code === "awaiting_reply") {
          askError.set(PHASE2_COPY.awaitingReply);
          return;
        }
        if (error.status >= 500) {
          askFailed.set({ opKey, body });
          askError.set(`${PHASE2_COPY.askFirstFailed}\n${PHASE2_COPY.askFirstFailedBody}`);
          return;
        }
        askError.set(errorMessage(error.code));
        return;
      }
      askFailed.set({ opKey, body });
      askError.set(`${PHASE2_COPY.askFirstFailed}\n${PHASE2_COPY.askFirstFailedBody}`);
    }
  }

  async function removeActivityConversationsLocally(activityId: string): Promise<void> {
    await localLifecycle.removeActivityConversations(
      options.session()?.id ?? null,
      activityId,
      (removed) => {
        const gone = new Set(removed);
        conversations.set(conversations().filter((item) => !gone.has(item.id)));
        const cur = options.route();
        if (cur.name === "conversation" && gone.has(cur.id)) markConversationGone(cur.id);
      },
    );
  }

  function localClientForSession(): Promise<LocalStoreClient | null> {
    return localLifecycle.forSession(options.session()?.id ?? null);
  }

  async function pollForeground(): Promise<void> {
    if (pollingForeground || options.session() === null) return;
    pollingForeground = true;
    try {
      localLifecycle.flushForeground();
      void refreshUnread();
      const cur = options.route();
      if (cur.name === "messages") {
        await refreshConversationsQuiet();
      } else if (cur.name === "conversation") {
        await Promise.all([refreshConversationQuiet(cur.id), refreshConversationsQuiet()]);
      } else if (cur.name === "notices") {
        await Promise.all([refreshNoticesQuiet(), refreshConversationsQuiet()]);
      } else if (cur.name === "notice") {
        await Promise.all([refreshNoticesQuiet(), refreshConversationsQuiet()]);
        const current = noticeDetail();
        if (current) {
          try {
            const fresh = await api.getNotice(current.id);
            const now = noticeDetail();
            if (now && now.id === fresh.id) noticeDetail.set(fresh);
          } catch {
            // Keep the current notice. The next poll tries again.
          }
          try {
            const activity = await api.getActivity(current.activity.id);
            const now = noticeDetail();
            if (now && now.id === current.id) noticeActivity.set(activity);
          } catch {
            // The activity snapshot stays on screen.
          }
        }
      }
    } finally {
      pollingForeground = false;
    }
  }

  function resetPrivateState(): void {
    conversationsSequence.reset();
    conversationSequence.reset();
    messagesSequence.reset();
    directContextSequence.reset();
    noticesSequence.reset();
    noticeSequence.reset();
    askSequence.reset();
    unreadSequence.reset();
    unread.set({ total: 0, direct: 0, activity_group: 0, notices: 0 });
    conversations.set([]);
    conversationsCursor.set(null);
    conversationsLoading.set(false);
    conversationsLoadingMore.set(false);
    conversationsError.set(null);
    conversation.set(null);
    conversationLoading.set(false);
    conversationError.set(null);
    conversationAccessLost.set(false);
    conversationLostKind.set(null);
    conversationLostActivityId.set(null);
    messages.set([]);
    messagesCursor.set(null);
    messagesLoading.set(false);
    messagesLoadingOlder.set(false);
    messagesError.set(null);
    directContextId.set(null);
    directContextActivity.set(null);
    directContextRequested = null;
    composerText.set("");
    sendBusy.set(false);
    sendError.set(null);
    failedSend.set(null);
    outboxItems.set([]);
    announcementEditorOpen.set(false);
    announcementDraft.set("");
    announcementBusy.set(false);
    announcementError.set(null);
    withdrawDialogOpen.set(false);
    notices.set([]);
    noticesCursor.set(null);
    noticesLoading.set(false);
    noticesLoadingMore.set(false);
    noticesError.set(null);
    noticesUnreadCount.set(0);
    noticesFilter.set("all");
    noticesReadAllDone.set(false);
    noticeDetail.set(null);
    noticeActivity.set(null);
    noticeLoading.set(false);
    noticeError.set(null);
    askActivity.set(null);
    askActivityLoading.set(false);
    askActivityError.set(null);
    askBody.set("");
    askBusy.set(false);
    askError.set(null);
    askFailed.set(null);
  }

  function buildLifecycleOptions(): LocalLifecycleOptions {
    return {
      host: options.localStoreHost ?? null,
      now: options.now,
      networkOnline: options.networkOnline,
      onOutboxItems: (items) => outboxItems.set(items),
      outboxView: {
        route: options.route,
        conversation,
        messages,
        conversations,
        ensureDirectContext,
      },
      onSent: (item, message) => {
        if (item.kind !== "ask_host") return;
        const cur = options.route();
        if (cur.name !== "ask_host" || cur.activityId !== item.activity_id) return;
        askBody.set("");
        askError.set(null);
        askBusy.set(false);
        askFailed.set(null);
        options.navigate({ name: "conversation", id: message.conversation_id });
      },
      untracked: options.untracked,
    };
  }

  localLifecycle =
    options.localLifecycle ??
    (options.createLocalLifecycle ?? ((lifecycleOptions) => new LocalLifecycle(lifecycleOptions)))(
      buildLifecycleOptions(),
    );

  return {
    unread,
    conversations,
    conversationsCursor,
    conversationsLoading,
    conversationsLoadingMore,
    conversationsError,
    conversation,
    conversationLoading,
    conversationError,
    conversationAccessLost,
    conversationLostKind,
    conversationLostActivityId,
    messages,
    messagesCursor,
    messagesLoading,
    messagesLoadingOlder,
    messagesError,
    directContextId,
    directContextActivity,
    composerText,
    sendBusy,
    sendError,
    failedSend,
    outboxItems,
    announcementEditorOpen,
    announcementDraft,
    announcementBusy,
    announcementError,
    withdrawDialogOpen,
    notices,
    noticesCursor,
    noticesLoading,
    noticesLoadingMore,
    noticesError,
    noticesUnreadCount,
    noticesFilter,
    noticesReadAllDone,
    noticeDetail,
    noticeActivity,
    noticeLoading,
    noticeError,
    askActivity,
    askActivityLoading,
    askActivityError,
    askBody,
    askBusy,
    askError,
    askFailed,
    conversationsSequence,
    conversationSequence,
    messagesSequence,
    noticesSequence,
    noticeSequence,
    askSequence,
    localLifecycle,
    refreshUnread,
    loadConversations,
    refreshConversationsQuiet,
    refreshConversationsFullQuiet,
    ensureConversationsForPane,
    resetConversationTransient,
    markConversationGone,
    handleConversationError,
    ensureDirectContext,
    advanceRead,
    reloadConversationFresh,
    loadConversation,
    loadOlderMessages,
    refreshConversationQuiet,
    directAwaitingReply,
    canCompose,
    submitMessage,
    retryOutbox,
    discardOutbox,
    retryFailedSend,
    openAnnouncementEditor,
    closeAnnouncementEditor,
    saveAnnouncement,
    askWithdrawAnnouncement,
    confirmWithdrawAnnouncement,
    unblockPeer,
    loadNotices,
    refreshNoticesQuiet,
    markNoticeReadById,
    loadNotice,
    readAllNotices,
    loadAskHost,
    submitAskHost,
    removeActivityConversationsLocally,
    localClientForSession,
    pollForeground,
    resetPrivateState,
  };
}
