import { host, mount, signal, Text, View } from "nsh";
import { UserAvatar } from "@gomate/app";
import { accountAvatarUrl } from "@gomate/app/avatar";

/**
 * Test-only entry: renders `UserAvatar` alone and exposes its image status, so
 * tests can assert the exact avatar URL the component requests.
 */
function testEntry() {
  const params = host.params as Record<string, unknown> | undefined;
  const userId = typeof params?.user_id === "string" ? params.user_id : null;
  const explicitAvatarUrl = typeof params?.avatar_url === "string" ? params.avatar_url : null;
  const sessionImage = typeof params?.session_image === "string" ? params.session_image : null;
  const profileLoaded = params?.profile_loaded !== false;
  const avatarUrl =
    params?.account_profile === true
      ? accountAvatarUrl(profileLoaded ? { avatar_url: explicitAvatarUrl } : null, sessionImage)
      : explicitAvatarUrl;
  const status = signal("idle");
  return (
    <View>
      <UserAvatar
        userId={userId}
        avatarUrl={avatarUrl}
        name="小满"
        initial="小"
        sizeClass="h-10 w-10"
        textClass="text-sm font-semibold text-foreground"
        onStatusChange={(event) => status.set(event.status)}
      />
      <Text testID="avatar-status">{status()}</Text>
    </View>
  );
}

mount(testEntry);
