import { Scroll, Text, View } from "nsh";
import { ActivityDetailContent } from "./ActivityDetailScreen";
import { AppearancePage } from "../AppearancePage";
import type { DraftError } from "../activity-form";
import type { ActivityDraft } from "../activity-form";
import type {
  AppearanceMode,
  AppearancePreference,
  AppearanceThemeId,
  ResolvedAppearance,
} from "../appearance";
import type { WebSession } from "../api";
import { ACTION_COPY } from "../messages";
import type { PlaceFilterState } from "../place-filters";
import type { Route, RouteInput } from "../routes";
import type {
  ActivityDetail,
  ActivityMember,
  ActivityPublic,
  LocationPublic,
  Notice,
  Tag,
} from "../types";
import type { ConfirmDialog } from "./DialogsScreen";
import { DiscoverList } from "./DiscoverScreen";
import { EditScreen, PublishScreen, type DraftAccessors } from "./PublishEditScreen";
import type { MeScreenProps } from "./MeScreen";
import { meContent } from "./MeScreen";
import type { MessagesScreenProps } from "./MessagesScreen";
import {
  askHostContent,
  conversationContent,
  messagesGuideContent,
  messagesListContent,
} from "./MessagesScreen";
import { NoticeDetail, NoticesList } from "./NoticesScreen";
import { PlaceDetail, PlacesList } from "./PlacesScreen";
import type { Accessor, SignalBox } from "./access";
import { screenSnowCap, type SnowDecorationProps } from "./decorations";

type ViewElement = ReturnType<typeof View>;

export interface PageContentScreenProps extends SnowDecorationProps {
  route: Accessor<Route>;
  narrow: Accessor<boolean>;
  session: Accessor<WebSession["user"] | null>;
  cityName: Accessor<string>;
  currentCityId: Accessor<string | null>;
  currentActivityId: Accessor<string | null>;
  currentPlaceId: Accessor<string | null>;
  goBack: (fallback: Route) => void;
  navigate: (input: RouteInput) => void;
  protectedContent: (kind: "trips" | "messages" | "me", heading?: string) => ViewElement;
  draftAccessors: DraftAccessors;
  messagesScreenProps: MessagesScreenProps;
  meScreenProps: MeScreenProps;
  tags: Accessor<Tag[]>;
  typePulse: ReturnType<typeof import("nsh").createAnimatedValue>;
  appearanceResolved: Accessor<ResolvedAppearance>;
  appearancePref: Accessor<AppearancePreference>;
  appearanceSyncError: Accessor<string | null>;
  setFestiveDecorations: (enabled: boolean) => void;
  setThemePreference: (theme: AppearanceThemeId) => void;
  setModePreference: (mode: AppearanceMode) => void;
  notices: Accessor<Notice[]>;
  noticesFilter: SignalBox<"all" | "unread">;
  noticesUnreadCount: Accessor<number>;
  noticesReadAllDone: Accessor<boolean>;
  noticesLoading: Accessor<boolean>;
  noticesError: Accessor<string | null>;
  noticesCursor: Accessor<string | null>;
  noticesLoadingMore: Accessor<boolean>;
  noticeDetail: Accessor<Notice | null>;
  noticeActivity: Accessor<ActivityDetail | null>;
  noticeLoading: Accessor<boolean>;
  noticeError: Accessor<string | null>;
  readAllNotices: () => Promise<void>;
  loadNotices: (reset: boolean) => Promise<void>;
  markNoticeReadById: (item: Notice) => Promise<void>;
  discoverItems: Accessor<ActivityPublic[]>;
  discoverCursor: Accessor<string | null>;
  discoverLoading: Accessor<boolean>;
  discoverLoadingMore: Accessor<boolean>;
  discoverError: Accessor<string | null>;
  selectedActivityId: Accessor<string | null>;
  discoverFilterState: () => { type: string | null; tagIds: string[] };
  loadDiscover: (reset: boolean, cityOverride?: string | null) => Promise<void>;
  selectActivity: (id: string) => void;
  applyDiscoverFilters: (type: string | null, tagIds: string[]) => void;
  pressDiscoverType: (value: string) => void;
  addDiscoverTag: (id: string) => void;
  removeDiscoverTag: (id: string) => void;
  openTagSheet: () => void;
  placesItems: Accessor<LocationPublic[]>;
  placesCursor: Accessor<string | null>;
  placesLoading: Accessor<boolean>;
  placesLoadingMore: Accessor<boolean>;
  placesError: Accessor<string | null>;
  placesFilterState: () => PlaceFilterState;
  desktopPlaces: Accessor<boolean>;
  selectedPlaceId: SignalBox<string | null>;
  placesSearchFocused: SignalBox<boolean>;
  placesSearchInput: Accessor<string>;
  changePlacesSearch: (value: string) => void;
  commitPlacesSearch: (raw: string) => void;
  clearPlacesSearch: () => void;
  pressPlaceType: (value: string) => void;
  togglePlacesOpenOnly: () => void;
  clearPlaceFilters: () => void;
  addPlaceTag: (id: string) => void;
  removePlaceTag: (id: string) => void;
  openPlaceTagSheet: () => void;
  loadPlaces: (reset: boolean, cityOverride?: string | null) => Promise<void>;
  selectPlace: (id: string) => void;
  placeDetail: Accessor<LocationPublic | null>;
  placeLoading: Accessor<boolean>;
  placeError: Accessor<string | null>;
  placeActivities: Accessor<ActivityPublic[]>;
  placeActivitiesCursor: Accessor<string | null>;
  placeActivitiesLoading: Accessor<boolean>;
  placeActivitiesError: Accessor<string | null>;
  discoverRouteForBack: () => Route;
  placesRouteForBack: () => Route;
  detail: Accessor<ActivityDetail | null>;
  loading: Accessor<boolean>;
  loadError: Accessor<string | null>;
  busy: Accessor<boolean>;
  pendingKind: Accessor<string | null>;
  actionError: Accessor<string | null>;
  notice: Accessor<string | null>;
  members: Accessor<ActivityMember[]>;
  membersLoading: Accessor<boolean>;
  membersError: Accessor<string | null>;
  memberTipId: SignalBox<string | null>;
  loadActivity: (id: string) => Promise<void>;
  loadMembers: (id: string) => Promise<void>;
  openShare: () => void;
  join: () => Promise<void>;
  openConfirm: (dialog: ConfirmDialog) => void;
  openPlaceShare: () => void;
  loadPlace: (id: string) => Promise<void>;
  loadPlaceActivities: (id: string, reset: boolean) => Promise<void>;
  currentDraft: () => ActivityDraft;
  publishStep: SignalBox<"form" | "review" | "done">;
  publishBusy: Accessor<boolean>;
  publishError: SignalBox<DraftError | null>;
  publishResult: Accessor<ActivityDetail | null>;
  nextPublishStep: () => void;
  submitPublish: () => Promise<void>;
  editId: Accessor<string | null>;
  editOriginal: Accessor<ActivityDetail | null>;
  editLoading: Accessor<boolean>;
  editLoadError: Accessor<string | null>;
  editStep: SignalBox<"form" | "review">;
  editBusy: Accessor<boolean>;
  editError: SignalBox<DraftError | null>;
  editErrorReload: SignalBox<boolean>;
  editKeyLocked: () => boolean;
  nextEditStep: () => void;
  submitEdit: () => Promise<void>;
  reloadEdit: () => Promise<void>;
}

export function pageContent(props: PageContentScreenProps) {
  const route = () => props.route();
  const narrow = () => props.narrow();
  const session = () => props.session();
  const cityName = () => props.cityName();
  const currentCityId = () => props.currentCityId();
  const currentActivityId = () => props.currentActivityId();
  const currentPlaceId = () => props.currentPlaceId();
  const goBack = (fallback: Route) => props.goBack(fallback);
  const navigate = props.navigate;
  const protectedContent = (kind: "trips" | "messages" | "me", heading?: string) =>
    props.protectedContent(kind, heading);
  const draftAccessors = props.draftAccessors;
  const messagesScreenProps = props.messagesScreenProps;
  const meScreenProps = props.meScreenProps;
  const tags = () => props.tags();
  const typePulse = props.typePulse;
  const appearanceResolved = () => props.appearanceResolved();
  const appearancePref = () => props.appearancePref();
  const appearanceSyncError = () => props.appearanceSyncError();
  const setFestiveDecorations = (enabled: boolean) => props.setFestiveDecorations(enabled);
  const setThemePreference = (theme: AppearanceThemeId) => props.setThemePreference(theme);
  const setModePreference = (mode: AppearanceMode) => props.setModePreference(mode);
  const notices = () => props.notices();
  const noticesFilter = props.noticesFilter;
  const noticesUnreadCount = () => props.noticesUnreadCount();
  const noticesReadAllDone = () => props.noticesReadAllDone();
  const noticesLoading = () => props.noticesLoading();
  const noticesError = () => props.noticesError();
  const noticesCursor = () => props.noticesCursor();
  const noticesLoadingMore = () => props.noticesLoadingMore();
  const noticeDetail = () => props.noticeDetail();
  const noticeActivity = () => props.noticeActivity();
  const noticeLoading = () => props.noticeLoading();
  const noticeError = () => props.noticeError();
  const readAllNotices = () => props.readAllNotices();
  const loadNotices = (reset: boolean) => props.loadNotices(reset);
  const markNoticeReadById = (item: Notice) => props.markNoticeReadById(item);
  const discoverItems = () => props.discoverItems();
  const discoverCursor = () => props.discoverCursor();
  const discoverLoading = () => props.discoverLoading();
  const discoverLoadingMore = () => props.discoverLoadingMore();
  const discoverError = () => props.discoverError();
  const selectedActivityId = () => props.selectedActivityId();
  const discoverFilterState = () => props.discoverFilterState();
  const loadDiscover = (reset: boolean, cityOverride?: string | null) =>
    props.loadDiscover(reset, cityOverride);
  const selectActivity = (id: string) => props.selectActivity(id);
  const applyDiscoverFilters = (type: string | null, tagIds: string[]) =>
    props.applyDiscoverFilters(type, tagIds);
  const pressDiscoverType = (value: string) => props.pressDiscoverType(value);
  const addDiscoverTag = (id: string) => props.addDiscoverTag(id);
  const removeDiscoverTag = (id: string) => props.removeDiscoverTag(id);
  const openTagSheet = () => props.openTagSheet();
  const placesItems = () => props.placesItems();
  const placesCursor = () => props.placesCursor();
  const placesLoading = () => props.placesLoading();
  const placesLoadingMore = () => props.placesLoadingMore();
  const placesError = () => props.placesError();
  const placesFilterState = () => props.placesFilterState();
  const selectedPlaceId = props.selectedPlaceId;
  const placesSearchFocused = props.placesSearchFocused;
  const placesSearchInput = () => props.placesSearchInput();
  const changePlacesSearch = (value: string) => props.changePlacesSearch(value);
  const commitPlacesSearch = (raw: string) => props.commitPlacesSearch(raw);
  const clearPlacesSearch = () => props.clearPlacesSearch();
  const pressPlaceType = (value: string) => props.pressPlaceType(value);
  const togglePlacesOpenOnly = () => props.togglePlacesOpenOnly();
  const clearPlaceFilters = () => props.clearPlaceFilters();
  const addPlaceTag = (id: string) => props.addPlaceTag(id);
  const removePlaceTag = (id: string) => props.removePlaceTag(id);
  const openPlaceTagSheet = () => props.openPlaceTagSheet();
  const loadPlaces = (reset: boolean, cityOverride?: string | null) =>
    props.loadPlaces(reset, cityOverride);
  const selectPlace = (id: string) => props.selectPlace(id);
  const placeDetail = () => props.placeDetail();
  const placeLoading = () => props.placeLoading();
  const placeError = () => props.placeError();
  const placeActivities = () => props.placeActivities();
  const placeActivitiesCursor = () => props.placeActivitiesCursor();
  const placeActivitiesLoading = () => props.placeActivitiesLoading();
  const placeActivitiesError = () => props.placeActivitiesError();
  const discoverRouteForBack = () => props.discoverRouteForBack();
  const placesRouteForBack = () => props.placesRouteForBack();
  const detail = () => props.detail();
  const loading = () => props.loading();
  const loadError = () => props.loadError();
  const busy = () => props.busy();
  const pendingKind = () => props.pendingKind();
  const actionError = () => props.actionError();
  const notice = () => props.notice();
  const members = () => props.members();
  const membersLoading = () => props.membersLoading();
  const membersError = () => props.membersError();
  const memberTipId = props.memberTipId;
  const loadActivity = (id: string) => props.loadActivity(id);
  const loadMembers = (id: string) => props.loadMembers(id);
  const openShare = () => props.openShare();
  const join = () => props.join();
  const openConfirm = (dialog: ConfirmDialog) => props.openConfirm(dialog);
  const openPlaceShare = () => props.openPlaceShare();
  const loadPlace = (id: string) => props.loadPlace(id);
  const loadPlaceActivities = (id: string, reset: boolean) => props.loadPlaceActivities(id, reset);
  const currentDraft = () => props.currentDraft();
  const publishStep = props.publishStep;
  const publishBusy = () => props.publishBusy();
  const publishError = props.publishError;
  const publishResult = () => props.publishResult();
  const nextPublishStep = () => props.nextPublishStep();
  const submitPublish = () => props.submitPublish();
  const editId = () => props.editId();
  const editOriginal = () => props.editOriginal();
  const editLoading = () => props.editLoading();
  const editLoadError = () => props.editLoadError();
  const editStep = props.editStep;
  const editBusy = () => props.editBusy();
  const editError = props.editError;
  const editErrorReload = props.editErrorReload;
  const editKeyLocked = () => props.editKeyLocked();
  const nextEditStep = () => props.nextEditStep();
  const submitEdit = () => props.submitEdit();
  const reloadEdit = () => props.reloadEdit();
  const snowCap = (testID: string, thickness = 9, mounds: 2 | 3 | 4 = 2) =>
    screenSnowCap(props.hasDecoration, testID, thickness, mounds);

  const cur = route();
  const noticesListView = (
    <NoticesList
      notices={notices}
      noticesFilter={noticesFilter}
      setNoticesFilter={(filter) => noticesFilter.set(filter)}
      noticesUnreadCount={noticesUnreadCount}
      noticesReadAllDone={noticesReadAllDone}
      noticesLoading={noticesLoading}
      noticesError={noticesError}
      noticesCursor={noticesCursor}
      noticesLoadingMore={noticesLoadingMore}
      onBack={() => goBack({ name: "messages" })}
      onReadAll={() => {
        void readAllNotices();
      }}
      onRetry={() => {
        void loadNotices(true);
      }}
      onLoadMore={() => {
        void loadNotices(false);
      }}
      onOpenNotice={(id) => navigate({ name: "notice", id })}
    />
  );
  const noticeDetailView = (
    <NoticeDetail
      narrow={narrow}
      noticeDetail={noticeDetail}
      noticeActivity={noticeActivity}
      noticeLoading={noticeLoading}
      noticeError={noticeError}
      onBack={() => goBack({ name: "notices" })}
      onMarkRead={(item) => {
        void markNoticeReadById(item);
      }}
      onOpenActivity={(id) => navigate({ name: "activity", id })}
    />
  );
  const discoverListView = (
    <DiscoverList
      cityName={cityName}
      items={discoverItems}
      loading={discoverLoading}
      error={discoverError}
      cursor={discoverCursor}
      loadingMore={discoverLoadingMore}
      selectedId={selectedActivityId}
      tags={tags}
      filterState={discoverFilterState}
      typePulse={typePulse}
      decorations={() => appearanceResolved().decorations}
      onRetry={() => {
        void loadDiscover(true);
      }}
      onLoadMore={() => {
        void loadDiscover(false);
      }}
      onPressActivity={(id) => {
        if (narrow()) {
          navigate({ name: "activity", id });
        } else {
          selectActivity(id);
        }
      }}
      onClearFilters={() => applyDiscoverFilters(null, [])}
      onPressType={pressDiscoverType}
      onAddTag={addDiscoverTag}
      onRemoveTag={removeDiscoverTag}
      onOpenTagSheet={openTagSheet}
    />
  );
  const placesListView = (
    <PlacesList
      cityName={cityName}
      items={placesItems}
      loading={placesLoading}
      error={placesError}
      cursor={placesCursor}
      loadingMore={placesLoadingMore}
      filterState={placesFilterState}
      selectedId={selectedPlaceId}
      compact={props.desktopPlaces}
      tags={tags}
      decorations={() => appearanceResolved().decorations}
      searchFocused={placesSearchFocused}
      searchInput={placesSearchInput}
      typePulse={typePulse}
      onSearchFocus={() => placesSearchFocused.set(true)}
      onSearchBlur={() => placesSearchFocused.set(false)}
      onChangeSearch={changePlacesSearch}
      onSubmitSearch={() => commitPlacesSearch(placesSearchInput())}
      onClearSearch={clearPlacesSearch}
      onPressType={pressPlaceType}
      onToggleOpenOnly={togglePlacesOpenOnly}
      onClearFilters={clearPlaceFilters}
      onAddTag={addPlaceTag}
      onRemoveTag={removePlaceTag}
      onOpenTagSheet={openPlaceTagSheet}
      onRetry={() => {
        void loadPlaces(true);
      }}
      onLoadMore={() => {
        void loadPlaces(false);
      }}
      onPressPlace={(id) => {
        if (route().name === "places" && !narrow()) {
          selectPlace(id);
        } else {
          navigate({ name: "place", id });
        }
      }}
    />
  );

  const narrowGuest = () => narrow() && session() === null;
  const activityDetailView = (
    <ActivityDetailContent
      narrowGuest={narrowGuest}
      showBack={() => route().name === "activity"}
      detail={detail}
      loading={loading}
      loadError={loadError}
      busy={busy}
      pendingKind={pendingKind}
      actionError={actionError}
      notice={notice}
      members={members}
      membersLoading={membersLoading}
      membersError={membersError}
      memberTipId={memberTipId}
      currentCityId={currentCityId}
      navigate={navigate}
      onBack={() => goBack(discoverRouteForBack())}
      onRetry={() => {
        const id = currentActivityId();
        if (id !== null) void loadActivity(id);
      }}
      onRetryMembers={() => {
        const id = detail()?.id;
        if (id) void loadMembers(id);
      }}
      onShare={openShare}
      onJoin={() => {
        void join();
      }}
      onConfirmActivity={() => openConfirm({ kind: "confirm" })}
      onCancelActivity={() => openConfirm({ kind: "cancel" })}
      onLeave={() => openConfirm({ kind: "leave" })}
      onRemoveMember={(userId, nickname) => openConfirm({ kind: "remove", userId, nickname })}
      onSetMemberTip={(userId) => memberTipId.set(userId)}
    />
  );
  const placeDetailView = (
    <PlaceDetail
      narrowGuest={narrowGuest}
      showBack={() => route().name === "place"}
      split={() => route().name === "places" && props.desktopPlaces()}
      notice={notice}
      loading={placeLoading}
      error={placeError}
      place={placeDetail}
      activities={placeActivities}
      activitiesCursor={placeActivitiesCursor}
      activitiesLoading={placeActivitiesLoading}
      activitiesError={placeActivitiesError}
      narrow={narrow}
      onBack={() => goBack(placesRouteForBack())}
      onShare={openPlaceShare}
      onRetryPlace={() => {
        const id = currentPlaceId();
        if (id !== null) void loadPlace(id);
      }}
      onRetryActivities={() => {
        const id = currentPlaceId();
        if (id !== null) void loadPlaceActivities(id, true);
      }}
      onSeePlaces={() => {
        selectedPlaceId.set(null);
        navigate({ name: "places", cityId: currentCityId() });
      }}
      onSeeAll={() =>
        navigate({
          name: "discover",
          cityId: currentCityId(),
          type: null,
          tagIds: [],
        })
      }
      onLoadMoreActivities={() => {
        const id = currentPlaceId();
        if (id !== null && !placeActivitiesLoading()) {
          void loadPlaceActivities(id, false);
        }
      }}
      onPressActivity={(id) => navigate({ name: "activity", id })}
    />
  );
  if (cur.name === "discover") {
    if (!narrow()) {
      return (
        <View testID="discover-split" class="flex-1 flex-row">
          <View
            testID="discover-list-pane"
            class="w-[380px] border-r border-border"
            style={{ position: "relative" }}
          >
            {snowCap("festive-snow-cap-discover-list", 8, 2)}
            <Scroll testID="discover-list-scroll" class="flex-1" contentClass="p-5">
              <View class="w-full gap-4">{discoverListView}</View>
            </Scroll>
          </View>
          <View testID="discover-detail-pane" class="flex-1" style={{ position: "relative" }}>
            {snowCap("festive-snow-cap-discover-detail", 8, 2)}
            <Scroll testID="discover-detail-scroll" class="flex-1" contentClass="p-5">
              <View class="w-full max-w-[560px] self-center gap-4">
                <If when={selectedActivityId() === null}>
                  <View
                    testID="discover-guide"
                    class="gap-2 rounded-(--radius-card) border border-border bg-card p-5 shadow-card"
                  >
                    <Text class="text-lg font-bold text-foreground">
                      {ACTION_COPY.discoverGuideTitle}
                    </Text>
                    <Text class="text-sm text-muted-foreground">
                      {ACTION_COPY.discoverGuideBody}
                    </Text>
                  </View>
                </If>
                <If when={selectedActivityId() !== null}>
                  <View class="gap-4">{activityDetailView}</View>
                </If>
              </View>
            </Scroll>
          </View>
        </View>
      );
    }
    return (
      <Scroll testID="discover-scroll" class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[640px] self-center gap-4">{discoverListView}</View>
      </Scroll>
    );
  }
  if (cur.name === "places") {
    if (!narrow()) {
      return (
        <View testID="places-split" class="flex-1 flex-row">
          <View
            testID="places-list-pane"
            class={
              props.desktopPlaces()
                ? "w-[420px] border-r border-border"
                : "w-[380px] border-r border-border"
            }
            style={{ position: "relative" }}
          >
            {snowCap("festive-snow-cap-places-list", 8, 2)}
            <Scroll
              testID="places-list-scroll"
              class="flex-1"
              contentClass={props.desktopPlaces() ? "p-3" : "p-5"}
            >
              <View class="w-full gap-4">{placesListView}</View>
            </Scroll>
          </View>
          <View testID="places-detail-pane" class="flex-1" style={{ position: "relative" }}>
            {snowCap("festive-snow-cap-places-detail", 8, 2)}
            <Scroll testID="places-detail-scroll" class="flex-1" contentClass="p-5">
              <View
                class={
                  props.desktopPlaces()
                    ? "w-full max-w-[720px] self-center gap-4"
                    : "w-full max-w-[560px] self-center gap-4"
                }
              >
                <If when={selectedPlaceId() === null}>
                  <View
                    testID="places-guide"
                    class="gap-2 rounded-(--radius-card) border border-border bg-card p-5 shadow-card"
                  >
                    <Text class="text-lg font-bold text-foreground">
                      {ACTION_COPY.placesGuideTitle}
                    </Text>
                    <Text class="text-sm text-muted-foreground">{ACTION_COPY.placesGuideBody}</Text>
                  </View>
                </If>
                <If when={selectedPlaceId() !== null}>
                  <View class="gap-4">{placeDetailView}</View>
                </If>
              </View>
            </Scroll>
          </View>
        </View>
      );
    }
    return (
      <Scroll testID="places-scroll" class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[640px] self-center gap-4">{placesListView}</View>
      </Scroll>
    );
  }
  if (cur.name === "place") {
    return (
      <Scroll testID="place-scroll" class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[560px] self-center gap-4">{placeDetailView}</View>
      </Scroll>
    );
  }
  if (cur.name === "activity") {
    return (
      <Scroll testID="activity-scroll" class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[560px] self-center gap-4">{activityDetailView}</View>
      </Scroll>
    );
  }
  if (cur.name === "publish") {
    return (
      <PublishScreen
        draft={draftAccessors}
        signedIn={() => session() !== null}
        navigate={navigate}
        currentDraft={currentDraft}
        step={publishStep}
        busy={publishBusy}
        error={publishError}
        result={publishResult}
        onNextStep={nextPublishStep}
        onSubmit={() => {
          void submitPublish();
        }}
        onBackToForm={() => {
          publishError.set(null);
          publishStep.set("form");
        }}
      />
    );
  }
  if (cur.name === "activity_edit") {
    return (
      <EditScreen
        draft={draftAccessors}
        signedIn={() => session() !== null}
        navigate={navigate}
        route={route}
        editId={editId}
        original={editOriginal}
        loading={editLoading}
        loadError={editLoadError}
        step={editStep}
        busy={editBusy}
        error={editError}
        errorReload={editErrorReload}
        keyLocked={editKeyLocked}
        currentDraft={currentDraft}
        onNextStep={nextEditStep}
        onSubmit={() => {
          void submitEdit();
        }}
        onReload={() => {
          void reloadEdit();
        }}
        onStepForm={() => editStep.set("form")}
        onBackToForm={() => {
          editError.set(null);
          editErrorReload.set(false);
          editStep.set("form");
        }}
      />
    );
  }
  if (cur.name === "messages" || cur.name === "conversation") {
    if (session() === null) {
      return (
        <Scroll testID="messages-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{protectedContent("messages")}</View>
        </Scroll>
      );
    }
    if (!narrow()) {
      return (
        <View testID="messages-split" class="flex-1 flex-row">
          <View
            testID="messages-list-pane"
            class="w-[380px] border-r border-border"
            style={{ position: "relative" }}
          >
            {snowCap("festive-snow-cap-messages-list", 8, 2)}
            <Scroll testID="messages-list-scroll" class="flex-1" contentClass="p-5">
              <View class="w-full gap-4">{messagesListContent(messagesScreenProps)}</View>
            </Scroll>
          </View>
          <View testID="messages-detail-pane" class="flex-1" style={{ position: "relative" }}>
            {snowCap("festive-snow-cap-messages-detail", 8, 2)}
            <Scroll testID="conversation-wide-scroll" class="flex-1" contentClass="p-5">
              <View class="w-full max-w-[560px] self-center gap-4">
                <If when={cur.name !== "conversation"}>
                  {messagesGuideContent(messagesScreenProps)}
                </If>
                <If when={cur.name === "conversation"}>
                  {conversationContent(messagesScreenProps)}
                </If>
              </View>
            </Scroll>
          </View>
        </View>
      );
    }
    if (cur.name === "conversation") {
      return (
        <Scroll testID="conversation-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">
            {conversationContent(messagesScreenProps)}
          </View>
        </Scroll>
      );
    }
    return (
      <Scroll testID="messages-scroll" class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[560px] self-center gap-4">
          {messagesListContent(messagesScreenProps)}
        </View>
      </Scroll>
    );
  }
  if (cur.name === "notices" || cur.name === "notice") {
    if (session() === null) {
      return (
        <Scroll testID="notices-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">
            {protectedContent("messages", "正式通知")}
          </View>
        </Scroll>
      );
    }
    if (!narrow()) {
      return (
        <View testID="notices-split" class="flex-1 flex-row">
          <View
            testID="messages-list-pane"
            class="w-[380px] border-r border-border"
            style={{ position: "relative" }}
          >
            {snowCap("festive-snow-cap-messages-list", 8, 2)}
            <Scroll testID="messages-list-scroll" class="flex-1" contentClass="p-5">
              <View class="w-full gap-4">{messagesListContent(messagesScreenProps)}</View>
            </Scroll>
          </View>
          <View testID="notices-detail-pane" class="flex-1" style={{ position: "relative" }}>
            {snowCap("festive-snow-cap-notices-detail", 8, 2)}
            <Scroll
              testID={cur.name === "notice" ? "notice-wide-scroll" : "notices-wide-scroll"}
              class="flex-1"
              contentClass="p-5"
            >
              <View class="w-full max-w-[560px] self-center gap-4">
                <If when={cur.name === "notices"}>{noticesListView}</If>
                <If when={cur.name === "notice"}>{noticeDetailView}</If>
              </View>
            </Scroll>
          </View>
        </View>
      );
    }
    if (cur.name === "notice") {
      return (
        <Scroll testID="notice-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{noticeDetailView}</View>
        </Scroll>
      );
    }
    return (
      <Scroll testID="notices-scroll" class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[560px] self-center gap-4">{noticesListView}</View>
      </Scroll>
    );
  }
  if (cur.name === "ask_host") {
    if (session() === null) {
      return (
        <Scroll testID="ask-host-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">
            {protectedContent("messages", "问发起人")}
          </View>
        </Scroll>
      );
    }
    return (
      <Scroll testID="ask-host-scroll" class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[560px] self-center gap-4">
          {askHostContent(messagesScreenProps)}
        </View>
      </Scroll>
    );
  }
  if (cur.name === "trips") {
    return (
      <Scroll testID="trips-scroll" class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[560px] self-center gap-4">{protectedContent("trips")}</View>
      </Scroll>
    );
  }
  if (cur.name === "appearance") {
    if (session() === null) {
      return (
        <Scroll testID="appearance-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{protectedContent("me")}</View>
        </Scroll>
      );
    }
    return (
      <Scroll testID="appearance-scroll" class="flex-1" contentClass="p-5">
        <AppearancePage
          campaign={appearanceResolved().campaign}
          festiveOn={appearancePref().festive_decorations}
          theme={appearancePref().theme}
          mode={appearancePref().mode}
          syncError={appearanceSyncError()}
          onBack={() => goBack({ name: "me" })}
          onToggleFestive={setFestiveDecorations}
          onSelectTheme={setThemePreference}
          onSelectMode={setModePreference}
        />
      </Scroll>
    );
  }
  if (cur.name === "me") {
    if (session() === null) {
      return (
        <Scroll testID="me-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{protectedContent("me")}</View>
        </Scroll>
      );
    }
    return (
      <Scroll testID="me-scroll" class="flex-1" contentClass="p-5">
        {meContent(meScreenProps)}
      </Scroll>
    );
  }
  return (
    <Scroll class="flex-1" contentClass="p-5">
      <View class="w-full max-w-[560px] self-center gap-4">
        <Text class="text-base text-muted-foreground">页面不可用</Text>
      </View>
    </Scroll>
  );
}
