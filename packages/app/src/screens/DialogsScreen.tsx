import { Dialog, Input } from "nsh/base";
import { Scroll, Text, View } from "nsh";
import type { FestiveDecoration } from "../appearance-campaigns";
import { cityDisplayName } from "../format";
import { ACTION_COPY, PHASE2_COPY, POSTER_COPY, PUBLISH_COPY } from "../messages";
import type { ActivityPublic, City, Conversation, LocationPublic, Tag } from "../types";
import { DiscoverTagSheet } from "./DiscoverScreen";
import type { Accessor, SignalBox } from "./access";
import { screenDialogSnow, type SnowDecorationProps } from "./decorations";
import { profileEditDialog, type MeScreenProps } from "./MeScreen";
import { PlacesTagSheet } from "./PlacesScreen";
import { PosterDialog, type PosterDialogState } from "../poster-dialog";
import type { PosterExportHost } from "../poster-export";

export type ConfirmDialog =
  | { kind: "leave" }
  | { kind: "confirm" }
  | { kind: "cancel" }
  | { kind: "remove"; userId: string; nickname: string }
  | { kind: "signout" }
  | { kind: "signout_unsent"; count: number }
  | { kind: "discard_profile" };

interface DialogsScreenWiring extends SnowDecorationProps {
  meScreenProps: MeScreenProps;
  narrow: Accessor<boolean>;
  tags: Accessor<Tag[]>;
  decorations: Accessor<readonly FestiveDecoration[]>;
  discoverFilterState: Accessor<{ type: string | null; tagIds: string[] }>;
  discoverItems: Accessor<ActivityPublic[]>;
  tagSheetOpen: SignalBox<boolean>;
  tagSheetDraft: SignalBox<string[]>;
  onCloseTagSheet: () => void;
  onToggleTagSheetDraft: (id: string) => void;
  onConfirmTagSheet: () => void;
  placesTagSheetOpen: SignalBox<boolean>;
  placesTagSheetDraft: SignalBox<string[]>;
  onClosePlaceTagSheet: () => void;
  onTogglePlaceTagSheetDraft: (id: string) => void;
  onConfirmPlaceTagSheet: () => void;
  profileEditing: Accessor<boolean>;
  cityDialogOpen: SignalBox<boolean>;
  cityDraft: SignalBox<string | null>;
  cities: Accessor<City[]>;
  citiesError: Accessor<string | null>;
  citiesLoaded: Accessor<boolean>;
  currentCityId: Accessor<string | null>;
  onApplyCity: () => void;
  locationDialogOpen: SignalBox<boolean>;
  locationDraft: SignalBox<string | null>;
  publishLocations: Accessor<LocationPublic[]>;
  publishLocationsLoading: Accessor<boolean>;
  publishLocationsError: Accessor<string | null>;
  onApplyLocationPicker: () => void;
  confirmDialog: SignalBox<ConfirmDialog | null>;
  confirmTitle: Accessor<string>;
  confirmBody: Accessor<string>;
  confirmActionLabel: Accessor<string>;
  confirmCancelLabel: Accessor<string>;
  onRunConfirmDialog: () => void;
  shareOpen: SignalBox<boolean>;
  shareUrl: Accessor<string>;
  shareError: Accessor<string | null>;
  canSystemShare: Accessor<boolean>;
  posterEntryVisible: Accessor<boolean>;
  onCopyShareLink: () => Promise<void>;
  onShareSystem: () => Promise<void>;
  onOpenActivityPoster: () => void;
  placeShareOpen: SignalBox<boolean>;
  placeShareUrlValue: Accessor<string>;
  placeShareError: Accessor<string | null>;
  onCopyPlaceLink: () => Promise<void>;
  onSharePlaceSystem: () => Promise<void>;
  onOpenPlacePoster: () => void;
  posterOpen: Accessor<boolean>;
  posterState: Accessor<PosterDialogState>;
  posterStatus: Accessor<string | null>;
  posterExportHost: PosterExportHost | null;
  onRunPosterAction: (kind: "save" | "share" | "copy") => Promise<void>;
  onRetryPoster: () => void;
  onClosePoster: () => void;
  conversation: Accessor<Conversation | null>;
  announcementEditorOpen: SignalBox<boolean>;
  withdrawDialogOpen: SignalBox<boolean>;
  announcementDraft: SignalBox<string>;
  announcementBusy: Accessor<boolean>;
  announcementError: SignalBox<string | null>;
  onCloseAnnouncementEditor: () => void;
  onSaveAnnouncement: () => Promise<void>;
  onAskWithdrawAnnouncement: () => void;
  onConfirmWithdrawAnnouncement: () => Promise<void>;
}

export interface DialogsScreenProps extends SnowDecorationProps {
  profile: Pick<DialogsScreenWiring, "meScreenProps" | "profileEditing">;
  catalog: Pick<
    DialogsScreenWiring,
    | "tags"
    | "decorations"
    | "cityDialogOpen"
    | "cityDraft"
    | "cities"
    | "citiesError"
    | "citiesLoaded"
    | "currentCityId"
    | "onApplyCity"
  >;
  discover: Pick<
    DialogsScreenWiring,
    | "discoverFilterState"
    | "discoverItems"
    | "tagSheetOpen"
    | "tagSheetDraft"
    | "onCloseTagSheet"
    | "onToggleTagSheetDraft"
    | "onConfirmTagSheet"
  >;
  places: Pick<
    DialogsScreenWiring,
    | "placesTagSheetOpen"
    | "placesTagSheetDraft"
    | "onClosePlaceTagSheet"
    | "onTogglePlaceTagSheetDraft"
    | "onConfirmPlaceTagSheet"
  >;
  activity: Pick<
    DialogsScreenWiring,
    | "locationDialogOpen"
    | "locationDraft"
    | "publishLocations"
    | "publishLocationsLoading"
    | "publishLocationsError"
    | "onApplyLocationPicker"
    | "confirmDialog"
    | "confirmTitle"
    | "confirmBody"
    | "confirmActionLabel"
    | "confirmCancelLabel"
    | "onRunConfirmDialog"
  >;
  sharing: Pick<
    DialogsScreenWiring,
    | "shareOpen"
    | "shareUrl"
    | "shareError"
    | "canSystemShare"
    | "posterEntryVisible"
    | "onCopyShareLink"
    | "onShareSystem"
    | "onOpenActivityPoster"
    | "placeShareOpen"
    | "placeShareUrlValue"
    | "placeShareError"
    | "onCopyPlaceLink"
    | "onSharePlaceSystem"
    | "onOpenPlacePoster"
    | "posterOpen"
    | "posterState"
    | "posterStatus"
    | "posterExportHost"
    | "onRunPosterAction"
    | "onRetryPoster"
    | "onClosePoster"
  >;
  messaging: Pick<
    DialogsScreenWiring,
    | "conversation"
    | "announcementEditorOpen"
    | "withdrawDialogOpen"
    | "announcementDraft"
    | "announcementBusy"
    | "announcementError"
    | "onCloseAnnouncementEditor"
    | "onSaveAnnouncement"
    | "onAskWithdrawAnnouncement"
    | "onConfirmWithdrawAnnouncement"
  >;
}

export function renderDialogs(props: DialogsScreenProps) {
  return createDialogViews(props).renderDialogs();
}

function createDialogViews(props: DialogsScreenProps) {
  const { profile, catalog, discover, places, activity, sharing, messaging } = props;
  const meScreenProps = profile.meScreenProps;
  const narrow = () => meScreenProps.narrow();
  const tags = () => catalog.tags();
  const decorations = () => catalog.decorations();
  const discoverFilterState = () => discover.discoverFilterState();
  const discoverItems = () => discover.discoverItems();
  const tagSheetOpen = () => discover.tagSheetOpen();
  const tagSheetDraft = discover.tagSheetDraft;
  const closeTagSheet = () => discover.onCloseTagSheet();
  const toggleTagSheetDraft = (id: string) => discover.onToggleTagSheetDraft(id);
  const confirmTagSheet = () => discover.onConfirmTagSheet();
  const placesTagSheetOpen = () => places.placesTagSheetOpen();
  const placesTagSheetDraft = places.placesTagSheetDraft;
  const closePlaceTagSheet = () => places.onClosePlaceTagSheet();
  const togglePlaceTagSheetDraft = (id: string) => places.onTogglePlaceTagSheetDraft(id);
  const confirmPlaceTagSheet = () => places.onConfirmPlaceTagSheet();
  const profileEditing = () => profile.profileEditing();
  const cityDialogOpen = catalog.cityDialogOpen;
  const cityDraft = catalog.cityDraft;
  const cities = () => catalog.cities();
  const citiesError = () => catalog.citiesError();
  const citiesLoaded = () => catalog.citiesLoaded();
  const currentCityId = () => catalog.currentCityId();
  const applyCity = () => catalog.onApplyCity();
  const locationDialogOpen = activity.locationDialogOpen;
  const locationDraft = activity.locationDraft;
  const publishLocations = () => activity.publishLocations();
  const publishLocationsLoading = () => activity.publishLocationsLoading();
  const publishLocationsError = () => activity.publishLocationsError();
  const applyLocationPicker = () => activity.onApplyLocationPicker();
  const confirmDialog = activity.confirmDialog;
  const confirmTitle = () => activity.confirmTitle();
  const confirmBody = () => activity.confirmBody();
  const confirmActionLabel = () => activity.confirmActionLabel();
  const confirmCancelLabel = () => activity.confirmCancelLabel();
  const runConfirmDialog = () => activity.onRunConfirmDialog();
  const shareOpen = sharing.shareOpen;
  const shareUrl = () => sharing.shareUrl();
  const shareError = () => sharing.shareError();
  const canSystemShare = () => sharing.canSystemShare();
  const posterEntryVisible = () => sharing.posterEntryVisible();
  const copyShareLink = () => sharing.onCopyShareLink();
  const shareSystem = () => sharing.onShareSystem();
  const openActivityPoster = () => sharing.onOpenActivityPoster();
  const placeShareOpen = sharing.placeShareOpen;
  const placeShareUrlValue = () => sharing.placeShareUrlValue();
  const placeShareError = () => sharing.placeShareError();
  const copyPlaceLink = () => sharing.onCopyPlaceLink();
  const sharePlaceSystem = () => sharing.onSharePlaceSystem();
  const openPlacePoster = () => sharing.onOpenPlacePoster();
  const posterOpen = () => sharing.posterOpen();
  const posterState = () => sharing.posterState();
  const posterStatus = () => sharing.posterStatus();
  const runPosterAction = (kind: "save" | "share" | "copy") => sharing.onRunPosterAction(kind);
  const retryPoster = () => sharing.onRetryPoster();
  const closePoster = () => sharing.onClosePoster();
  const posterExportHost = sharing.posterExportHost;
  const conversation = () => messaging.conversation();
  const announcementEditorOpen = () => messaging.announcementEditorOpen();
  const withdrawDialogOpen = messaging.withdrawDialogOpen;
  const announcementDraft = messaging.announcementDraft;
  const announcementBusy = () => messaging.announcementBusy();
  const announcementError = messaging.announcementError;
  const closeAnnouncementEditor = () => messaging.onCloseAnnouncementEditor();
  const saveAnnouncement = () => messaging.onSaveAnnouncement();
  const askWithdrawAnnouncement = () => messaging.onAskWithdrawAnnouncement();
  const confirmWithdrawAnnouncement = () => messaging.onConfirmWithdrawAnnouncement();
  const dialogSnow = () => screenDialogSnow(props.hasDecoration);

  function renderPhase2Dialogs() {
    const conv = conversation();
    return (
      <View>
        <If when={announcementEditorOpen() && !withdrawDialogOpen()}>
          <Dialog
            testID="announcement-editor-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={PHASE2_COPY.announcementEditorTitle}
            onOpenChange={(event) => {
              if (!event.open) closeAnnouncementEditor();
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text class="text-xs text-muted-foreground">
              {PHASE2_COPY.announcementEditorEyebrow}
            </Text>
            <Text
              testID="announcement-editor-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.announcementEditorTitle}
            </Text>
            <View class="gap-1">
              <Text class="text-sm font-semibold text-(--ink-2)">
                {PHASE2_COPY.announcementFieldLabel}
              </Text>
              <Input
                testID="announcement-input"
                value={announcementDraft()}
                onChange={(e) => {
                  announcementDraft.set(e.value);
                  if (announcementError() !== null) announcementError.set(null);
                }}
                placeholder={PHASE2_COPY.announcementPlaceholder}
                multiline={true}
                class="min-h-28 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
            </View>
            <Text class="text-xs text-muted-foreground">{PHASE2_COPY.announcementHint}</Text>
            <If when={announcementError() !== null}>
              <Text testID="announcement-error" class="text-sm text-destructive">
                {announcementError() ?? ""}
              </Text>
            </If>
            <View class="gap-2">
              <View
                testID="announcement-update"
                role="button"
                accessibilityState={{ disabled: announcementBusy() }}
                onPress={() => {
                  void saveAnnouncement();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {PHASE2_COPY.announcementUpdate}
                </Text>
              </View>
              <If when={conv?.announcement !== null && conv?.announcement !== undefined}>
                <View
                  testID="announcement-withdraw"
                  role="button"
                  accessibilityState={{ disabled: announcementBusy() }}
                  onPress={askWithdrawAnnouncement}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-destructive bg-card px-5 py-3 active:bg-(--pink)"
                >
                  <Text class="text-base font-semibold text-destructive">
                    {PHASE2_COPY.announcementWithdraw}
                  </Text>
                </View>
              </If>
              <View
                testID="announcement-editor-cancel"
                role="button"
                accessibilityState={{ disabled: announcementBusy() }}
                onPress={closeAnnouncementEditor}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">取消</Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={withdrawDialogOpen()}>
          <Dialog
            testID="withdraw-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={PHASE2_COPY.announcementWithdrawTitle}
            onOpenChange={(event) => {
              if (!event.open && !announcementBusy()) withdrawDialogOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="withdraw-dialog-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.announcementWithdrawTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">
              {PHASE2_COPY.announcementWithdrawBody}
            </Text>
            <If when={announcementError() !== null}>
              <Text testID="announcement-error" class="text-sm text-destructive">
                {announcementError() ?? ""}
              </Text>
            </If>
            <View class="gap-2">
              <View
                testID="withdraw-confirm"
                role="button"
                accessibilityState={{ disabled: announcementBusy() }}
                onPress={() => {
                  void confirmWithdrawAnnouncement();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-destructive px-5 py-3 shadow-card"
              >
                <Text class="text-base font-bold text-destructive-foreground">
                  {PHASE2_COPY.announcementWithdrawConfirm}
                </Text>
              </View>
              <View
                testID="withdraw-cancel"
                role="button"
                accessibilityState={{ disabled: announcementBusy() }}
                onPress={() => {
                  if (!announcementBusy()) withdrawDialogOpen.set(false);
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">
                  {PHASE2_COPY.announcementWithdrawCancel}
                </Text>
              </View>
            </View>
          </Dialog>
        </If>
      </View>
    );
  }

  function renderDialogs() {
    return (
      <View>
        <If when={tagSheetOpen()}>
          <DiscoverTagSheet
            narrow={narrow}
            tags={tags}
            draft={tagSheetDraft}
            filterTagIds={() => discoverFilterState().tagIds}
            resultCount={() => discoverItems().length}
            decorations={decorations}
            onClose={closeTagSheet}
            onToggleDraft={toggleTagSheetDraft}
            onResetDraft={() => tagSheetDraft.set([])}
            onConfirm={confirmTagSheet}
          />
        </If>
        <If when={placesTagSheetOpen()}>
          <PlacesTagSheet
            narrow={narrow}
            tags={tags}
            draft={placesTagSheetDraft}
            decorations={decorations}
            onClose={closePlaceTagSheet}
            onToggleDraft={togglePlaceTagSheetDraft}
            onResetDraft={() => placesTagSheetDraft.set([])}
            onConfirm={confirmPlaceTagSheet}
          />
        </If>
        <If when={profileEditing() && !narrow()}>{profileEditDialog(meScreenProps)}</If>
        <If when={cityDialogOpen()}>
          <Dialog
            testID="city-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={ACTION_COPY.cityTitle}
            onOpenChange={(event) => {
              if (!event.open) cityDialogOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="city-dialog-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {ACTION_COPY.cityTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{ACTION_COPY.citySubtitle}</Text>
            <If when={citiesError() !== null}>
              <Text testID="city-error" class="text-sm text-destructive">
                {citiesError() ?? ""}
              </Text>
            </If>
            <If when={!citiesLoaded() && citiesError() === null}>
              <Text class="text-sm text-muted-foreground">加载中…</Text>
            </If>
            <View role="list" class="gap-2">
              <Each of={cities()} key={(entry) => entry.id}>
                {(entry) => {
                  const city = entry();
                  return (
                    <View
                      testID={`city-option-${city.id}`}
                      role="button"
                      accessibilityState={{ selected: cityDraft() === city.id }}
                      onPress={() => cityDraft.set(city.id)}
                      class={
                        cityDraft() === city.id
                          ? "flex-row items-center justify-between rounded-(--radius-field) border border-(--amber-line) bg-(--amber-soft) px-4 py-3"
                          : "flex-row items-center justify-between rounded-(--radius-field) border border-transparent px-4 py-3"
                      }
                    >
                      <Text class="text-base text-foreground">{cityDisplayName(city.name)}</Text>
                      <If when={currentCityId() === city.id}>
                        <Text class="text-sm text-muted-foreground">{ACTION_COPY.cityCurrent}</Text>
                      </If>
                    </View>
                  );
                }}
              </Each>
            </View>
            <Text class="text-xs text-muted-foreground">{ACTION_COPY.cityNote}</Text>
            <View class="gap-2">
              <View
                testID="city-apply"
                role="button"
                accessibilityState={{ disabled: cityDraft() === null }}
                onPress={applyCity}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {ACTION_COPY.cityApply}
                </Text>
              </View>
              <View
                testID="city-cancel"
                role="button"
                onPress={() => cityDialogOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">取消</Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={locationDialogOpen()}>
          <Dialog
            testID="location-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={PUBLISH_COPY.locationDialogTitle}
            onOpenChange={(event) => {
              if (!event.open) locationDialogOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="location-dialog-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {PUBLISH_COPY.locationDialogTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{PUBLISH_COPY.locationDialogBody}</Text>
            <If when={publishLocationsLoading() && publishLocations().length === 0}>
              <Text class="text-sm text-muted-foreground">加载中…</Text>
            </If>
            <If when={publishLocationsError() !== null}>
              <Text testID="location-error" class="text-sm text-destructive">
                {publishLocationsError() ?? ""}
              </Text>
            </If>
            <If
              when={
                !publishLocationsLoading() &&
                publishLocationsError() === null &&
                publishLocations().length === 0
              }
            >
              <Text testID="location-empty" class="text-sm text-muted-foreground">
                {PUBLISH_COPY.locationEmpty}
              </Text>
            </If>
            <Scroll
              testID="location-options"
              class="w-full flex-none"
              contentClass="gap-2"
              style={{ maxHeight: 320 }}
            >
              <View role="list" class="gap-2">
                <Each of={publishLocations()} key={(entry) => entry.id}>
                  {(entry) => (
                    <View
                      testID={`location-option-${entry().id}`}
                      role="button"
                      accessibilityState={{ selected: locationDraft() === entry().id }}
                      onPress={() => locationDraft.set(entry().id)}
                      class={
                        locationDraft() === entry().id
                          ? "gap-0 rounded-(--radius-field) border border-(--amber-line) bg-(--amber-soft) px-4 py-3"
                          : "gap-0 rounded-(--radius-field) border border-transparent px-4 py-3"
                      }
                    >
                      <Text class="text-base text-foreground">{entry().name}</Text>
                      <Text class="text-xs text-muted-foreground">{entry().address}</Text>
                    </View>
                  )}
                </Each>
              </View>
            </Scroll>
            <View class="gap-2">
              <View
                testID="location-apply"
                role="button"
                accessibilityState={{ disabled: locationDraft() === null }}
                onPress={applyLocationPicker}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {PUBLISH_COPY.locationApply}
                </Text>
              </View>
              <View
                testID="location-cancel"
                role="button"
                onPress={() => locationDialogOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">取消</Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={confirmDialog() !== null}>
          <Dialog
            testID="confirm-dialog"
            open={true}
            role="alertdialog"
            accessibilityLabel={confirmTitle()}
            onOpenChange={(event) => {
              if (!event.open) confirmDialog.set(null);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="confirm-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {confirmTitle()}
            </Text>
            <Text testID="confirm-body" class="text-base text-muted-foreground">
              {confirmBody()}
            </Text>
            <View class="gap-2">
              <View
                testID="confirm-action"
                role="button"
                onPress={runConfirmDialog}
                class={
                  confirmDialog()?.kind === "leave" ||
                  confirmDialog()?.kind === "cancel" ||
                  confirmDialog()?.kind === "remove" ||
                  confirmDialog()?.kind === "signout" ||
                  confirmDialog()?.kind === "signout_unsent" ||
                  confirmDialog()?.kind === "discard_profile"
                    ? "min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-destructive bg-card px-5 py-3 active:bg-(--pink)"
                    : "min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
                }
              >
                <Text
                  class={
                    confirmDialog()?.kind === "leave" ||
                    confirmDialog()?.kind === "cancel" ||
                    confirmDialog()?.kind === "remove" ||
                    confirmDialog()?.kind === "signout" ||
                    confirmDialog()?.kind === "signout_unsent" ||
                    confirmDialog()?.kind === "discard_profile"
                      ? "text-base font-semibold text-destructive"
                      : "text-base font-bold text-primary-foreground"
                  }
                >
                  {confirmActionLabel()}
                </Text>
              </View>
              <View
                testID="confirm-cancel"
                role="button"
                onPress={() => confirmDialog.set(null)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">{confirmCancelLabel()}</Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={shareOpen()}>
          <Dialog
            testID="share-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={ACTION_COPY.shareTitle}
            onOpenChange={(event) => {
              if (!event.open) shareOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="share-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {ACTION_COPY.shareTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{ACTION_COPY.shareBody}</Text>
            <View class="rounded-(--radius-field) bg-muted p-3">
              <Text testID="share-url" class="text-sm text-foreground">
                {shareUrl()}
              </Text>
            </View>
            <If when={shareError() !== null}>
              <Text testID="share-error" class="text-sm text-destructive">
                {shareError() ?? ""}
              </Text>
            </If>
            <View class="gap-2">
              <View
                testID="share-copy"
                role="button"
                onPress={() => {
                  void copyShareLink();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {ACTION_COPY.shareCopy}
                </Text>
              </View>
              <If when={canSystemShare()}>
                <View
                  testID="share-system"
                  role="button"
                  onPress={() => {
                    void shareSystem();
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
                >
                  <Text class="text-base font-semibold text-(--ink-2)">
                    {ACTION_COPY.shareSystem}
                  </Text>
                </View>
              </If>
              <If when={posterEntryVisible()}>
                <View
                  testID="share-poster"
                  role="button"
                  onPress={openActivityPoster}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
                >
                  <Text class="text-base font-semibold text-(--ink-2)">{POSTER_COPY.entry}</Text>
                </View>
              </If>
              <View
                testID="share-cancel"
                role="button"
                onPress={() => shareOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">
                  {ACTION_COPY.shareCancel}
                </Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={placeShareOpen()}>
          <Dialog
            testID="place-share-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={POSTER_COPY.placeShareTitle}
            onOpenChange={(event) => {
              if (!event.open) placeShareOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="place-share-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {POSTER_COPY.placeShareTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{POSTER_COPY.placeShareBody}</Text>
            <View class="rounded-(--radius-field) bg-muted p-3">
              <Text testID="place-share-url" class="text-sm text-foreground">
                {placeShareUrlValue()}
              </Text>
            </View>
            <If when={placeShareError() !== null}>
              <Text testID="place-share-error" class="text-sm text-destructive">
                {placeShareError() ?? ""}
              </Text>
            </If>
            <View class="gap-2">
              <View
                testID="place-share-copy"
                role="button"
                onPress={() => {
                  void copyPlaceLink();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {POSTER_COPY.placeShareCopy}
                </Text>
              </View>
              <If when={canSystemShare()}>
                <View
                  testID="place-share-system"
                  role="button"
                  onPress={() => {
                    void sharePlaceSystem();
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
                >
                  <Text class="text-base font-semibold text-(--ink-2)">
                    {ACTION_COPY.shareSystem}
                  </Text>
                </View>
              </If>
              <View
                testID="place-share-poster"
                role="button"
                onPress={openPlacePoster}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">{POSTER_COPY.entry}</Text>
              </View>
              <View
                testID="place-share-cancel"
                role="button"
                onPress={() => placeShareOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">
                  {ACTION_COPY.shareCancel}
                </Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={posterOpen()}>
          <PosterDialog
            state={posterState()}
            status={posterStatus()}
            posterExportHost={posterExportHost}
            onSave={() => {
              void runPosterAction("save");
            }}
            onShare={() => {
              void runPosterAction("share");
            }}
            onCopy={() => {
              void runPosterAction("copy");
            }}
            onRetry={retryPoster}
            onClose={closePoster}
          />
        </If>
        {renderPhase2Dialogs()}
      </View>
    );
  }

  return { renderDialogs };
}
