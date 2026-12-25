import { Text, View } from "nsh";
import { BrandMark } from "../appearance/warm-ui";

const prompts = {
  me: {
    heading: "",
    title: "先登录，认领你的主页",
    description: "登录后，资料、行程和消息都由你自己掌握。",
  },
  trips: {
    heading: "我的行程",
    title: "你的周末行程，都在这儿",
    description: "登录后，参加过和发起的活动都会在这里等你。",
  },
  messages: {
    heading: "消息",
    title: "同行者的消息都在这里",
    description: "加入活动后，大家的消息会在这里碰头。",
  },
};

const features = ["管理昵称、头像和个人简介", "查看你发起和参加的行程", "加入活动、和同行者聊天"];

export function GuestTabPrompt(props: {
  kind: keyof typeof prompts;
  onLogin: () => void;
  onDiscover: () => void;
}) {
  const prompt = prompts[props.kind];
  const profile = props.kind === "me";
  return (
    <View testID={`guest-${props.kind}`} class="items-center gap-4 py-5">
      <If when={!profile}>
        <Text
          role="header"
          accessibilityLevel={1}
          class="self-start text-2xl font-extrabold text-foreground"
        >
          {prompt.heading}
        </Text>
      </If>
      <View class="h-[76px] w-[76px] items-center justify-center rounded-full bg-(--amber-soft)">
        <If when={profile}>
          <BrandMark size={44} />
        </If>
        <If when={!profile}>
          <Text class="text-3xl">{props.kind === "trips" ? "🗓️" : "💬"}</Text>
        </If>
      </View>
      <View class="items-center gap-2 px-3">
        <Text
          role="header"
          accessibilityLevel={profile ? 1 : 2}
          class="text-center text-[21px] font-extrabold text-foreground"
        >
          {prompt.title}
        </Text>
        <Text class="text-center text-sm leading-[1.5] text-(--ink-2)">{prompt.description}</Text>
      </View>
      <View class="w-full max-w-[360px] gap-3">
        <View
          testID="require-login"
          role="button"
          onPress={props.onLogin}
          class="min-h-12 items-center justify-center rounded-(--radius-chip) bg-primary px-5 shadow-amber active:bg-(--amber-deep)"
        >
          <Text class="text-base font-bold text-primary-foreground">登录 / 注册</Text>
        </View>
        <View
          testID="guest-go-discover"
          role="button"
          onPress={props.onDiscover}
          class="min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-5 active:bg-(--amber-soft)"
        >
          <Text class="text-sm font-bold text-foreground">
            {profile ? "先逛逛发现" : "去发现看看"}
          </Text>
        </View>
      </View>
      <If when={profile}>
        <View class="w-full max-w-[360px] gap-3 rounded-(--radius-card) border border-border bg-card p-4">
          {features.map((feature, index) => (
            <View class="flex-row items-center gap-3">
              <View class="h-6 w-6 items-center justify-center rounded-full bg-(--amber-soft)">
                <Text class="text-xs font-bold text-(--amber-ink)">{String(index + 1)}</Text>
              </View>
              <Text class="flex-1 text-sm text-(--ink-2)">{feature}</Text>
            </View>
          ))}
        </View>
        <Text class="text-center text-xs text-muted-foreground">浏览公开地点和活动无需登录</Text>
      </If>
    </View>
  );
}
