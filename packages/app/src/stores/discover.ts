import { createAnimatedValue, signal } from "nsh";
import type { LocalStoreClient } from "../local-store";
import type { StateSignal } from "../local/local-lifecycle";
import { toggleDiscoverTagId } from "../places/place-filters";
import type { ActivityDetail, ActivityMember, ActivityPublic, Paged } from "../core/types";
import { createRequestSequence } from "./sequence";

export interface DiscoverLoadOptions {
  reset: boolean;
  resolveCity: () => Promise<string | null>;
  fetchPage: (cursor: string | null, cityId: string) => Promise<Paged<ActivityPublic>>;
  isCurrent?: () => boolean;
  errorText?: (error: unknown) => string;
  onLoaded?: () => void;
}

export interface DiscoverDetailLoadOptions {
  id: string;
  isCurrent: () => boolean;
  getClient: () => Promise<LocalStoreClient | null>;
  cache: Record<string, ActivityDetail>;
  loadMembers: (id: string) => Promise<void>;
  loadWithLocal: (
    client: LocalStoreClient | null,
    id: string,
    view: DiscoverDetailView,
  ) => Promise<void>;
}

export interface DiscoverDetailView {
  cache: Record<string, ActivityDetail>;
  shown: () => boolean;
  detail: StateSignal<ActivityDetail | null>;
  loading: StateSignal<boolean>;
  loadError: StateSignal<string | null>;
  members: StateSignal<ActivityMember[]>;
  membersError: StateSignal<string | null>;
  membersLoading: StateSignal<boolean>;
  loadMembers: (id: string) => void;
}

export interface DiscoverActionOptions {
  id?: string;
  kind: string;
  run: () => Promise<ActivityDetail | void>;
  isCurrent: (id: string) => boolean;
  errorText: (error: unknown) => string;
  isUnauthenticated: (error: unknown) => boolean;
  onUnauthenticated: (id: string) => void;
  shouldRefresh: (error: unknown) => boolean;
  refresh: (id: string) => Promise<void>;
  onUpdated?: (detail: ActivityDetail) => void;
  onSuccess?: (detail: ActivityDetail | void) => Promise<void> | void;
}

export interface DiscoverStoreOptions {
  resolveCity: (override?: string | null) => Promise<string | null>;
  filters: () => { type: string | null; tagIds: string[] };
  navigateFilters: (type: string | null, tagIds: string[]) => void;
  pulseType?: () => void;
  fetchPage: (input: {
    cursor: string | null;
    cityId: string;
    type: string | null;
    tagIds: string[];
  }) => Promise<Paged<ActivityPublic>>;
  getClient: () => Promise<LocalStoreClient | null>;
  activityCache: Record<string, ActivityDetail>;
  loadWithLocal: (
    client: LocalStoreClient | null,
    id: string,
    view: DiscoverDetailView,
  ) => Promise<void>;
  getMembers: (id: string) => Promise<ActivityMember[]>;
  isCurrent: () => boolean;
  isActivityCurrent: (id: string) => boolean;
  errorText: (error: unknown) => string;
  isUnauthenticated: (error: unknown) => boolean;
  onUnauthenticated: (id: string) => void;
  shouldRefresh: (error: unknown) => boolean;
  join: (id: string, revision: number) => Promise<ActivityDetail>;
  leave: (id: string) => Promise<ActivityDetail>;
  confirm: (id: string, revision: number) => Promise<ActivityDetail>;
  cancel: (id: string) => Promise<ActivityDetail>;
  removeMember: (id: string, userId: string) => Promise<ActivityDetail>;
  removeActivityConversations: (id: string) => Promise<void>;
  onNotice: (message: string) => void;
  onLoaded?: () => void;
  onClearConfirm?: () => void;
  onReloadList: () => Promise<void>;
}

export type DiscoverStore = ReturnType<typeof createDiscoverStore>;

export function createDiscoverStore() {
  const items = signal<ActivityPublic[]>([]);
  const cursor = signal<string | null>(null);
  const loading = signal(false);
  const loadingMore = signal(false);
  const error = signal<string | null>(null);
  const selectedActivityId = signal<string | null>(null);
  const tagSheetOpen = signal(false);
  const tagSheetDraft = signal<string[]>([]);
  const typePulse = createAnimatedValue(1);
  const detail = signal<ActivityDetail | null>(null);
  const detailLoading = signal(false);
  const detailError = signal<string | null>(null);
  const members = signal<ActivityMember[]>([]);
  const membersLoading = signal(false);
  const membersError = signal<string | null>(null);
  const busy = signal(false);
  const pendingKind = signal<string | null>(null);
  const actionError = signal<string | null>(null);
  const notice = signal<string | null>(null);
  const sequence = createRequestSequence();
  const detailSequence = createRequestSequence();
  let configured: DiscoverStoreOptions | null = null;

  async function load(options: DiscoverLoadOptions): Promise<void> {
    const seq = sequence.next();
    if (options.reset) {
      loading.set(true);
      loadingMore.set(false);
      error.set(null);
      items.set([]);
      cursor.set(null);
    } else {
      loadingMore.set(true);
      error.set(null);
    }
    try {
      const cityId = await options.resolveCity();
      if (!sequence.isCurrent(seq) || options.isCurrent?.() === false) return;
      if (cityId === null) {
        error.set("暂无可浏览的城市");
        return;
      }
      const page = await options.fetchPage(options.reset ? null : cursor(), cityId);
      if (!sequence.isCurrent(seq) || options.isCurrent?.() === false) return;
      const existing = options.reset ? [] : items();
      const seen = new Set(existing.map((item) => item.id));
      items.set([...existing, ...page.items.filter((item) => !seen.has(item.id))]);
      cursor.set(page.next_cursor);
      options.onLoaded?.();
    } catch (errorValue) {
      if (sequence.isCurrent(seq)) {
        error.set(
          options.errorText?.(errorValue) ??
            (errorValue instanceof Error ? errorValue.message : "网络异常，请稍后重试"),
        );
      }
    } finally {
      if (sequence.isCurrent(seq)) {
        loading.set(false);
        loadingMore.set(false);
      }
    }
  }

  async function loadDetail(options: DiscoverDetailLoadOptions): Promise<void> {
    const seq = detailSequence.next();
    detailLoading.set(true);
    detailError.set(null);
    membersError.set(null);
    membersLoading.set(false);
    const client = await options.getClient();
    if (!detailSequence.isCurrent(seq) || !options.isCurrent()) return;
    await options.loadWithLocal(client, options.id, {
      cache: options.cache,
      shown: () => detailSequence.isCurrent(seq) && options.isCurrent(),
      detail,
      loading: detailLoading,
      loadError: detailError,
      members,
      membersError,
      membersLoading,
      loadMembers: (id) => {
        void options.loadMembers(id);
      },
    });
  }

  async function loadMembers(
    id: string,
    options: {
      getMembers: (id: string) => Promise<ActivityMember[]>;
      isCurrent: (id: string) => boolean;
      errorText: (error: unknown) => string;
    },
  ): Promise<void> {
    membersLoading.set(true);
    membersError.set(null);
    try {
      const next = await options.getMembers(id);
      if (options.isCurrent(id)) members.set(next);
    } catch (errorValue) {
      if (options.isCurrent(id)) {
        members.set([]);
        membersError.set(options.errorText(errorValue));
      }
    } finally {
      if (options.isCurrent(id)) membersLoading.set(false);
    }
  }

  async function runAction(options: DiscoverActionOptions): Promise<void> {
    const current = detail();
    const id = options.id ?? current?.id;
    if (current === null || id === undefined || busy()) return;
    busy.set(true);
    pendingKind.set(options.kind);
    actionError.set(null);
    notice.set(null);
    try {
      const updated = await options.run();
      if (updated !== undefined) {
        options.onUpdated?.(updated);
        if (options.isCurrent(id)) detail.set(updated);
      }
      await options.onSuccess?.(updated);
    } catch (errorValue) {
      if (options.isUnauthenticated(errorValue)) {
        options.onUnauthenticated(id);
      } else {
        actionError.set(options.errorText(errorValue));
        if (options.shouldRefresh(errorValue)) await options.refresh(id);
      }
    } finally {
      busy.set(false);
      pendingKind.set(null);
    }
  }

  function selectActivity(id: string): void {
    selectedActivityId.set(id);
    actionError.set(null);
    notice.set(null);
    detailError.set(null);
    detail.set(null);
    members.set([]);
    membersError.set(null);
    membersLoading.set(false);
    detailSequence.next();
    if (configured !== null) void loadActivity(id);
  }

  function configure(options: DiscoverStoreOptions): void {
    configured = options;
  }

  function filterState(): { type: string | null; tagIds: string[] } {
    return configured?.filters() ?? { type: null, tagIds: [] };
  }

  function applyFilters(type: string | null, tagIds: string[]): void {
    configured?.navigateFilters(type, tagIds);
  }

  function openTagSheet(): void {
    tagSheetDraft.set([...filterState().tagIds]);
    tagSheetOpen.set(true);
  }

  function closeTagSheet(): void {
    tagSheetOpen.set(false);
    tagSheetDraft.set([]);
  }

  function toggleTagSheetDraft(id: string): void {
    tagSheetDraft.set(toggleDiscoverTagId(tagSheetDraft(), id));
  }

  function confirmTagSheet(): void {
    const current = filterState();
    const draft = [...tagSheetDraft()];
    closeTagSheet();
    applyFilters(current.type, draft);
  }

  function pressType(value: string | null): void {
    const current = filterState();
    const next = value;
    if (next === current.type) return;
    if (next !== null) configured?.pulseType?.();
    applyFilters(next, current.tagIds);
  }

  function addTag(id: string): void {
    const current = filterState();
    if (current.tagIds.includes(id)) return;
    applyFilters(current.type, [...current.tagIds, id]);
  }

  function removeTag(id: string): void {
    const current = filterState();
    applyFilters(
      current.type,
      current.tagIds.filter((value) => value !== id),
    );
  }

  async function reload(cityOverride?: string | null): Promise<void> {
    const options = configured;
    if (options === null) return;
    await load({
      reset: true,
      resolveCity: () => options.resolveCity(cityOverride),
      fetchPage: (cursor, cityId) =>
        options.fetchPage({
          cursor,
          cityId,
          ...options.filters(),
        }),
      isCurrent: options.isCurrent,
      errorText: options.errorText,
      onLoaded: options.onLoaded,
    });
  }

  async function loadMore(): Promise<void> {
    const options = configured;
    if (options === null) return;
    await load({
      reset: false,
      resolveCity: () => options.resolveCity(),
      fetchPage: (cursor, cityId) =>
        options.fetchPage({
          cursor,
          cityId,
          ...options.filters(),
        }),
      isCurrent: options.isCurrent,
      errorText: options.errorText,
      onLoaded: options.onLoaded,
    });
  }

  async function loadActivity(id: string): Promise<void> {
    const options = configured;
    if (options === null) return;
    await loadDetail({
      id,
      isCurrent: () => options.isActivityCurrent(id),
      getClient: options.getClient,
      cache: options.activityCache,
      loadMembers: (memberId) => loadMembersFor(memberId),
      loadWithLocal: options.loadWithLocal,
    });
  }

  async function loadMembersFor(id: string): Promise<void> {
    const options = configured;
    if (options === null) return;
    await loadMembers(id, {
      getMembers: options.getMembers,
      isCurrent: options.isActivityCurrent,
      errorText: options.errorText,
    });
  }

  async function runConfiguredAction(
    kind: string,
    run: () => Promise<ActivityDetail | void>,
    onSuccess?: (updated: ActivityDetail | void) => Promise<void> | void,
  ): Promise<void> {
    const options = configured;
    if (options === null) return;
    await runAction({
      kind,
      run,
      isCurrent: options.isActivityCurrent,
      errorText: options.errorText,
      isUnauthenticated: options.isUnauthenticated,
      onUnauthenticated: options.onUnauthenticated,
      shouldRefresh: options.shouldRefresh,
      refresh: async (id) => {
        await loadActivity(id);
        await options.onReloadList();
      },
      onUpdated: (updated) => {
        options.activityCache[updated.id] = updated;
      },
      onSuccess,
    });
  }

  function currentActionDetail(): ActivityDetail | null {
    return detail();
  }

  async function joinCurrent(): Promise<void> {
    const options = configured;
    const current = currentActionDetail();
    if (options === null || current === null) return;
    options.onClearConfirm?.();
    await runConfiguredAction(
      "join",
      () => options.join(current.id, current.plan_revision),
      async (updated) => {
        if (updated?.viewer?.can_view_members === true) await loadMembersFor(updated.id);
        await options.onReloadList();
      },
    );
  }

  async function leaveCurrent(): Promise<void> {
    const options = configured;
    const current = currentActionDetail();
    if (options === null || current === null) return;
    options.onClearConfirm?.();
    await runConfiguredAction(
      "leave",
      () => options.leave(current.id),
      async (updated) => {
        await options.removeActivityConversations(current.id);
        options.onNotice("已退出活动");
        if (updated?.viewer?.can_view_members === true) await loadMembersFor(current.id);
        else {
          members.set([]);
          membersError.set(null);
          membersLoading.set(false);
        }
        await options.onReloadList();
      },
    );
  }

  async function confirmCurrent(): Promise<void> {
    const options = configured;
    const current = currentActionDetail();
    if (options === null || current === null) return;
    options.onClearConfirm?.();
    await runConfiguredAction(
      "confirm",
      () => options.confirm(current.id, current.plan_revision),
      async (updated) => {
        options.onNotice("已确认成行，停止招募");
        if (updated?.viewer?.can_view_members === true) await loadMembersFor(updated.id);
        await options.onReloadList();
      },
    );
  }

  async function cancelCurrent(): Promise<void> {
    const options = configured;
    const current = currentActionDetail();
    if (options === null || current === null) return;
    options.onClearConfirm?.();
    await runConfiguredAction(
      "cancel",
      () => options.cancel(current.id),
      async (updated) => {
        options.onNotice("活动已取消");
        if (updated?.viewer?.can_view_members === true) await loadMembersFor(updated.id);
        await options.onReloadList();
      },
    );
  }

  async function removeCurrentMember(userId: string, nickname: string): Promise<void> {
    const options = configured;
    const current = currentActionDetail();
    if (options === null || current === null) return;
    options.onClearConfirm?.();
    await runConfiguredAction(
      "remove",
      () => options.removeMember(current.id, userId),
      async (updated) => {
        options.onNotice(`已将${nickname}移出活动`);
        if (updated?.viewer?.can_view_members === true) await loadMembersFor(current.id);
        await options.onReloadList();
      },
    );
  }

  return {
    items,
    cursor,
    loading,
    loadingMore,
    error,
    selectedActivityId,
    tagSheetOpen,
    tagSheetDraft,
    typePulse,
    detail,
    detailLoading,
    detailError,
    members,
    membersLoading,
    membersError,
    busy,
    pendingKind,
    actionError,
    notice,
    sequence,
    detailSequence,
    load,
    loadDetail,
    loadMembers,
    runAction,
    selectActivity,
    configure,
    filterState,
    applyFilters,
    openTagSheet,
    closeTagSheet,
    toggleTagSheetDraft,
    confirmTagSheet,
    pressType,
    addTag,
    removeTag,
    reload,
    loadMore,
    loadActivity,
    loadMembersFor,
    joinCurrent,
    leaveCurrent,
    confirmCurrent,
    cancelCurrent,
    removeCurrentMember,
  };
}
