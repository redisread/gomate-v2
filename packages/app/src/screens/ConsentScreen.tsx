import { Text, View } from "nsh";
import { CONSENT_COPY, consentDescription, consentTitle, currentAccountLabel } from "../messages";
import type { ScopeCopy } from "../oauth";
import { BrandMark } from "../warm-ui";
import type { Accessor } from "./access";
import type { SnowDecorationProps } from "./decorations";

export type ConsentView =
  | { phase: "loading" }
  | {
      phase: "ready";
      appName: string;
      redirectUri: string;
      scopes: string[];
      account: string;
      oauthQuery: string;
      state: string | null;
    }
  | { phase: "expired" }
  | { phase: "abnormal" }
  | { phase: "failed" }
  // The callback URL was handed to the OS (NSH Web opens a new tab): this tab
  // stays in a terminal state, with no actions and no further requests.
  | { phase: "accepted" }
  | { phase: "cancelled" };

export interface ConsentScreenProps extends SnowDecorationProps {
  consent: Accessor<ConsentView>;
  consentScopes: Accessor<ScopeCopy>;
  consentBusy: Accessor<boolean>;
  consentAction: Accessor<"accept" | "cancel" | null>;
  consentError: Accessor<string | null>;
  onCloseThisPage: () => void;
  onSwitchAccount: () => Promise<void>;
  onSubmitConsent: (accept: boolean) => Promise<void>;
}

export function ConsentScreen(props: ConsentScreenProps) {
  const consent = () => props.consent();
  const consentScopes = () => props.consentScopes();
  const consentBusy = () => props.consentBusy();
  const consentAction = () => props.consentAction();
  const consentError = () => props.consentError();
  const hasDecoration = props.hasDecoration;
  const closeThisPage = () => props.onCloseThisPage();
  const switchAccount = () => props.onSwitchAccount();
  const submitConsent = (accept: boolean) => props.onSubmitConsent(accept);

  return (
    <View class="w-full max-w-[420px] self-center gap-4 px-5 pb-8 pt-24">
      <View class="gap-4 rounded-(--radius-panel) border border-border bg-card p-6 shadow-card">
        <View class="flex-row items-center gap-2">
          <BrandMark size={28} hat={hasDecoration("santa_hat")} />
          <Text class="text-base font-extrabold tracking-tight text-foreground">GoMate</Text>
        </View>

        <If when={consent().phase === "loading"}>
          <Text
            testID="consent-loading"
            role="header"
            accessibilityLevel={1}
            class="text-xl font-extrabold tracking-tight text-muted-foreground"
          >
            {CONSENT_COPY.loading}
          </Text>
        </If>

        <If when={consent().phase === "expired"}>
          <Text
            testID="consent-expired-title"
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-foreground"
          >
            {CONSENT_COPY.expiredTitle}
          </Text>
          <Text testID="consent-expired-body" class="text-base text-muted-foreground">
            {CONSENT_COPY.expiredBody}
          </Text>
          <Text class="text-sm text-muted-foreground">{CONSENT_COPY.expiredFooter}</Text>
          <View
            testID="consent-close"
            role="button"
            onPress={closeThisPage}
            class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.close}</Text>
          </View>
        </If>

        <If when={consent().phase === "abnormal"}>
          <Text
            testID="consent-abnormal-title"
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-destructive"
          >
            {CONSENT_COPY.abnormalTitle}
          </Text>
          <Text testID="consent-abnormal-body" class="text-base text-muted-foreground">
            {CONSENT_COPY.abnormalBody}
          </Text>
          <View
            testID="consent-close"
            role="button"
            onPress={closeThisPage}
            class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.close}</Text>
          </View>
        </If>

        <If when={consent().phase === "failed"}>
          <Text testID="consent-failed" class="text-base text-destructive">
            {CONSENT_COPY.submitFailed}
          </Text>
          <View
            testID="consent-close"
            role="button"
            onPress={closeThisPage}
            class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.close}</Text>
          </View>
        </If>

        <If when={consent().phase === "accepted" || consent().phase === "cancelled"}>
          <Text
            testID="consent-terminal-title"
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-foreground"
          >
            {consent().phase === "accepted"
              ? CONSENT_COPY.terminalAllowTitle
              : CONSENT_COPY.terminalCancelTitle}
          </Text>
          <Text testID="consent-terminal-body" class="text-base text-muted-foreground">
            {CONSENT_COPY.terminalBody}
          </Text>
          <View
            testID="consent-close"
            role="button"
            onPress={closeThisPage}
            class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.close}</Text>
          </View>
        </If>

        <If when={consent().phase === "ready"}>
          <Text
            testID="consent-title"
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-foreground"
          >
            {consentTitle(
              consent().phase === "ready" ? (consent() as { appName: string }).appName : "",
            )}
          </Text>
          <Text testID="consent-description" class="text-base text-muted-foreground">
            {consentDescription(
              consent().phase === "ready" ? (consent() as { appName: string }).appName : "",
            )}
          </Text>

          <View role="list" class="gap-2">
            <If when={consentScopes().identity !== null}>
              <View role="row">
                <Text testID="consent-scope" class="text-base text-foreground">
                  {consentScopes().identity ?? ""}
                </Text>
              </View>
            </If>
            <If when={consentScopes().offline}>
              <View role="row" class="gap-1">
                <Text testID="consent-scope" class="text-base text-foreground">
                  在这台设备上保持登录（30 天）
                </Text>
                <Text testID="consent-scope-note" class="text-sm text-muted-foreground">
                  {CONSENT_COPY.offlineNote}
                </Text>
              </View>
            </If>
          </View>

          <View class="gap-1 rounded-(--radius-field) bg-muted p-4">
            <Text class="text-sm text-muted-foreground">{CONSENT_COPY.redirectLabel}</Text>
            <Text testID="consent-redirect-uri" class="text-sm font-medium text-foreground">
              {consent().phase === "ready"
                ? (consent() as { redirectUri: string }).redirectUri
                : ""}
            </Text>
          </View>

          <View class="gap-1">
            <Text testID="consent-account" class="text-sm text-muted-foreground">
              {currentAccountLabel(
                consent().phase === "ready" ? (consent() as { account: string }).account : "",
              )}
            </Text>
            <View
              testID="consent-switch-account"
              role="button"
              accessibilityState={{ disabled: consentBusy() }}
              onPress={() => {
                void switchAccount();
              }}
              class="self-start py-2"
            >
              <Text class="text-sm font-semibold text-(--amber-ink) underline underline-offset-2">
                {CONSENT_COPY.switchAccount}
              </Text>
            </View>
          </View>

          <If when={consentError() !== null}>
            <Text testID="consent-error" class="text-base text-destructive">
              {consentError() ?? ""}
            </Text>
          </If>

          <View class="gap-2">
            <View
              testID="consent-allow"
              role="button"
              accessibilityState={{ disabled: consentBusy() }}
              onPress={() => {
                void submitConsent(true);
              }}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {consentBusy() && consentAction() === "accept"
                  ? CONSENT_COPY.allowing
                  : CONSENT_COPY.allow}
              </Text>
            </View>
            <View
              testID="consent-cancel"
              role="button"
              accessibilityState={{ disabled: consentBusy() }}
              onPress={() => {
                void submitConsent(false);
              }}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.cancel}</Text>
            </View>
          </View>
        </If>
      </View>
    </View>
  );
}
