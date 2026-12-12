import type { NoticeItem } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { markOpenedFromActivity } from "./origin";

/** `POST /v1/notices/{id}/read` and refresh the list. Fire and forget: failing to mark read blocks nothing. */
export function useMarkRead() {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    mutationFn: (noticeId: string) => api.markNoticeRead(noticeId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.notices }),
  });
  return useCallback(
    (notice: NoticeItem) => {
      if (notice.readAt === null) mutate(notice.id);
    },
    [mutate],
  );
}

/**
 * Routes for a notice, by the `target` the service computed at read time (contracts/api.md).
 * Pushes into another tab use `withAnchor`: that tab's stack gets its root under the page, so the iOS edge swipe has a screen to go
 * back to (a lone route cannot be swiped away) and `useOriginBack` pops the page and returns to Activity.
 */
export function useNoticeRoutes() {
  const router = useRouter();
  return {
    /** Where tapping the notice in the list goes: the child, the org page, a confirm screen, or only the notice. */
    open(n: NoticeItem): void {
      const { target } = n;
      if (target.type === "child") {
        markOpenedFromActivity(target.childId);
        router.push(
          { pathname: "/(tabs)/kids/[childId]", params: { childId: target.childId } },
          { withAnchor: true },
        );
      } else if (target.type === "confirm_acceptance" && n.childId) {
        markOpenedFromActivity(n.childId);
        router.push(
          {
            pathname: "/(tabs)/kids/[childId]/confirm/[inviteId]",
            params: { childId: n.childId, inviteId: target.inviteId },
          },
          { withAnchor: true },
        );
      } else if (target.type === "admin_org") {
        markOpenedFromActivity(target.organizationId);
        router.push(
          {
            pathname: "/(tabs)/admin/[orgId]",
            params: { orgId: target.organizationId },
          },
          { withAnchor: true },
        );
      } else if (target.type === "confirm_admin_acceptance") {
        markOpenedFromActivity(target.organizationId);
        router.push(
          {
            pathname: "/(tabs)/admin/[orgId]/confirm/[inviteId]",
            params: { orgId: target.organizationId, inviteId: target.inviteId },
          },
          { withAnchor: true },
        );
      } else if (target.type === "team_event") {
        markOpenedFromActivity(target.teamId);
        router.push(
          {
            pathname: "/(tabs)/admin/teams/[teamId]/events/[eventId]",
            params: { teamId: target.teamId, eventId: target.eventId },
          },
          { withAnchor: true },
        );
      } else if (target.type === "team_schedule") {
        markOpenedFromActivity(target.teamId);
        router.push(
          {
            pathname: "/(tabs)/admin/teams/[teamId]/schedule",
            params: { teamId: target.teamId },
          },
          { withAnchor: true },
        );
      } else if (target.type === "child_event") {
        markOpenedFromActivity(target.teamId);
        router.push(
          {
            pathname: "/(tabs)/kids/[childId]/teams/[teamId]/events/[eventId]",
            params: { childId: target.childId, teamId: target.teamId, eventId: target.eventId },
          },
          { withAnchor: true },
        );
      } else if (target.type === "child_schedule") {
        markOpenedFromActivity(target.teamId);
        router.push(
          {
            pathname: "/(tabs)/kids/[childId]/teams/[teamId]/schedule",
            params: { childId: target.childId, teamId: target.teamId },
          },
          { withAnchor: true },
        );
      } else if (target.type === "chat_report") {
        markOpenedFromActivity(target.reportId);
        router.push({
          pathname: "/(tabs)/home/activity/chat-report/[reportId]",
          params: { reportId: target.reportId, orgId: target.organizationId },
        });
      } else {
        router.push({ pathname: "/(tabs)/home/activity/[noticeId]", params: { noticeId: n.id } });
      }
    },
  };
}
