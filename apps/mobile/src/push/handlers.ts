import { PushData } from "@sm/contracts";
import { useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { queryKeys } from "@/api/keys";
import { useSession } from "@/auth/session";
import { syncPushRegistration } from "./registration";

/**
 * Foreground display and the Android channel (contracts/push.md). Call once at app start (module scope of
 * the root layout). SDK 58 shows foreground notifications by default; this makes it explicit.
 */
export function configureNotifications(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === "android") {
    void Notifications.setNotificationChannelAsync("notices", {
      name: "Updates",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
}

/** The notice id in a tapped push, or null when the payload is not exactly `{ v: 1, noticeId }`. */
export function noticeIdFromResponse(
  response: Notifications.NotificationResponse | null | undefined,
): string | null {
  const parsed = PushData.safeParse(response?.notification.request.content.data);
  return parsed.success ? parsed.data.noticeId : null;
}

let lastHandled: string | null = null;

/**
 * Root-layout hook (spike S2: the listener lives at the root, not in a screen). Signed in:
 *  - a tapped push (warm or cold start) opens `/(tabs)/activity/[noticeId]`; the lock gate is above the
 *    navigator, so it still shows first. The detail screen (`from=push`) fetches the notice and, for
 *    `confirm_acceptance`, replaces itself with the child profile and the confirm screen above it.
 *  - a push received in the foreground refreshes the notices list;
 *  - this phone's registration is refreshed (token, last seen).
 */
export function useNotificationResponses(): void {
  const { status } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (status !== "signedIn") return;
    const open = (response: Notifications.NotificationResponse | null) => {
      const noticeId = noticeIdFromResponse(response);
      const key = response
        ? `${response.notification.request.identifier}:${response.actionIdentifier}`
        : null;
      if (!noticeId || key === lastHandled) return;
      lastHandled = key;
      router.push({ pathname: "/(tabs)/activity/[noticeId]", params: { noticeId, from: "push" } });
    };
    const tapped = Notifications.addNotificationResponseReceivedListener(open);
    const received = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notices });
    });
    void Notifications.getLastNotificationResponseAsync().then(open);
    void syncPushRegistration();
    return () => {
      tapped.remove();
      received.remove();
    };
  }, [status, router, queryClient]);
}
