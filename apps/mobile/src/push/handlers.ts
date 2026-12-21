import { PushData } from "@sm/contracts";
import { useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { isChildScheduleKey, queryKeys } from "@/api/keys";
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

export type PushTarget =
  | { kind: "notice"; noticeId: string }
  | { kind: "chat"; chatPostId: string };

/** What a tapped push points at, or null when the payload is neither `{ v: 1, noticeId }` nor `{ v: 1, chatPostId }`. */
export function pushTargetFromResponse(
  response: Notifications.NotificationResponse | null | undefined,
): PushTarget | null {
  const parsed = PushData.safeParse(response?.notification.request.content.data);
  if (!parsed.success) return null;
  if ("chatPostId" in parsed.data) return { kind: "chat", chatPostId: parsed.data.chatPostId };
  return { kind: "notice", noticeId: parsed.data.noticeId };
}

let lastHandled: string | null = null;

/**
 * Root-layout hook (spike S2: the listener lives at the root, not in a screen). Signed in:
 *  - a tapped push (warm or cold start) opens `/(tabs)/home/activity/[noticeId]`; the lock gate is above the
 *    navigator, so it still shows first. The detail screen (`from=push`) fetches the notice and, for
 *    a chat report, replaces itself with the report page.
 *  - a tapped chat push returns the Chat stack to its root, then opens `/(tabs)/chat/open/[postId]` (the resolver replaces itself with the room);
 *  - a push received in the foreground refreshes the notices list and the chat queries, and a notice the teams' schedules;
 *  - this phone's registration is refreshed (token, last seen).
 */
export function useNotificationResponses(): void {
  const { status } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (status !== "signedIn") return;
    const open = (response: Notifications.NotificationResponse | null) => {
      const target = pushTargetFromResponse(response);
      const key = response
        ? `${response.notification.request.identifier}:${response.actionIdentifier}`
        : null;
      if (!target || key === lastHandled) return;
      lastHandled = key;
      if (target.kind === "chat") {
        // Return the Chat stack to its root first: a room already open would otherwise stay under the new one (the same room twice, or
        // two rooms deep), and Back must reach the Chat root (spec "Navigation and focus contract").
        router.dismissTo("/(tabs)/chat");
        router.push({
          pathname: "/(tabs)/chat/open/[postId]",
          params: { postId: target.chatPostId },
        });
        return;
      }
      // `withAnchor`: Activity's root goes under the notice even when Home is already on screen, so Back is notice -> Activity -> Home.
      router.push(
        {
          pathname: "/(tabs)/home/activity/[noticeId]",
          params: { noticeId: target.noticeId, from: "push" },
        },
        { withAnchor: true },
      );
    };
    const tapped = Notifications.addNotificationResponseReceivedListener(open);
    const received = Notifications.addNotificationReceivedListener((n) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notices });
      void queryClient.invalidateQueries({ queryKey: queryKeys.chatAll });
      // A notice can be about an event (cancelled, moved): the next events on screen are read again (035). A chat message is not.
      const data = PushData.safeParse(n?.request?.content.data);
      if (data.success && "noticeId" in data.data)
        void queryClient.invalidateQueries({
          predicate: ({ queryKey }) =>
            isChildScheduleKey(queryKey) || (queryKey[0] === "teams" && queryKey[2] === "schedule"),
        });
    });
    void Notifications.getLastNotificationResponseAsync().then(open);
    void syncPushRegistration();
    return () => {
      tapped.remove();
      received.remove();
    };
  }, [status, router, queryClient]);
}
