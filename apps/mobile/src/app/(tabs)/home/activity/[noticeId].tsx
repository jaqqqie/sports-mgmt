import { useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { LoadError, retryTransient } from "@/features/common/errors";
import { formatWhen } from "@/features/common/format";
import { useStringParam } from "@/features/common/params";
import { noticeNote, noticeSentence } from "@/features/notices/noticeText";
import { useMarkRead, useNoticeRoutes } from "@/features/notices/openNotice";
import { Button, Heading, Screen, Text } from "@/ui";

/**
 * Notice detail (FR-024, FR-025, US3-2). Opened for notices with nothing else to open, and from a
 * push (which carries only the notice id). Marks the notice read; actions follow `target`.
 */
export default function NoticeDetail() {
  const router = useRouter();
  const noticeId = useStringParam("noticeId");
  const fromPush = useStringParam("from") === "push";
  const notice = useQuery({
    queryKey: queryKeys.notice(noticeId),
    queryFn: () => api.notice(noticeId),
    enabled: noticeId !== "",
    retry: retryTransient,
  });
  const markRead = useMarkRead();
  const routes = useNoticeRoutes();
  const sentenceRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(sentenceRef, notice.isSuccess);

  const data = notice.data;
  useEffect(() => {
    if (data) markRead(data);
  }, [data, markRead]);

  // FR-031 "Confirm acceptance": opened from a push, a notice that asks for confirmation goes straight to the
  // confirm screen with the child profile under it, so Back lands on the child. (The lock gate is above the
  // navigator, so the lock still shows first.) From the Activity list the notice is opened by `useNoticeRoutes`.
  const confirmChildId =
    fromPush && data?.target.type === "confirm_acceptance" ? data.childId : null;
  const confirmInviteId = data?.target.type === "confirm_acceptance" ? data.target.inviteId : null;
  const redirected = useRef(false);
  useEffect(() => {
    if (!confirmChildId || !confirmInviteId || redirected.current) return;
    redirected.current = true;
    router.replace({ pathname: "/(tabs)/kids/[childId]", params: { childId: confirmChildId } });
    router.push({
      pathname: "/(tabs)/kids/[childId]/confirm/[inviteId]",
      params: { childId: confirmChildId, inviteId: confirmInviteId },
    });
  }, [confirmChildId, confirmInviteId, router]);

  // The same for an admin acceptance: the org page goes under the confirm screen, so Back lands on the org.
  const adminTarget =
    fromPush && data?.target.type === "confirm_admin_acceptance" ? data.target : null;
  const adminRedirected = useRef(false);
  useEffect(() => {
    if (!adminTarget || adminRedirected.current) return;
    adminRedirected.current = true;
    router.replace({
      pathname: "/(tabs)/admin/[orgId]",
      params: { orgId: adminTarget.organizationId },
    });
    router.push({
      pathname: "/(tabs)/admin/[orgId]/confirm/[inviteId]",
      params: { orgId: adminTarget.organizationId, inviteId: adminTarget.inviteId },
    });
  }, [adminTarget, router]);

  // 012: opened from a push, a chat report notice replaces itself with the report page, so Back lands on Activity.
  const reportTarget = fromPush && data?.target.type === "chat_report" ? data.target : null;
  const reportRedirected = useRef(false);
  useEffect(() => {
    if (!reportTarget || reportRedirected.current) return;
    reportRedirected.current = true;
    router.replace({
      pathname: "/(tabs)/home/activity/chat-report/[reportId]",
      params: { reportId: reportTarget.reportId, orgId: reportTarget.organizationId },
    });
  }, [reportTarget, router]);

  const missing = isApiError(notice.error, "not_found");
  useEffect(() => {
    if (missing) router.replace("/(tabs)/home/activity");
  }, [missing, router]);

  const note = data ? noticeNote(data) : null;
  const target = data?.target;
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Notice" }} />
      <Heading>Notice</Heading>
      {notice.isError && !missing ? (
        <LoadError error={notice.error} onRetry={() => void notice.refetch()} />
      ) : null}
      {data ? (
        <>
          <Text ref={sentenceRef} variant="heading" testID="notice-sentence">
            {noticeSentence(data)}
          </Text>
          <Text tone="muted">{formatWhen(data.createdAt)}</Text>
          {note ? <Text testID="notice-note">{note}</Text> : null}
          {target?.type === "child" ? (
            <Button
              label="Open child"
              testID="notice-open-child"
              onPress={() => routes.open(data)}
            />
          ) : null}
          {target?.type === "confirm_acceptance" ? (
            <Button
              label="Review and confirm"
              testID="notice-open-confirm"
              onPress={() => routes.open(data)}
            />
          ) : null}
          {target?.type === "admin_org" ? (
            <Button
              label="Open organization"
              testID="notice-open-org"
              onPress={() => routes.open(data)}
            />
          ) : null}
          {target?.type === "confirm_admin_acceptance" ? (
            <Button
              label="Review and confirm"
              testID="notice-open-confirm"
              onPress={() => routes.open(data)}
            />
          ) : null}
          {target?.type === "my_team" ? (
            <Button
              label="Open team"
              testID="notice-open-team"
              // `navigate`, not `dismissTo`: the tab navigator does not handle POP_TO, so a `dismissTo` from Activity into
              // the Teams tab did nothing on the phone (blocker 18). NAVIGATE switches tabs; in the Teams stack it takes
              // over a team page already on top instead of stacking a copy, and pushes otherwise. `withAnchor` puts the
              // Teams root under the page when Teams was never opened, so Back and a re-tap of Teams reach it.
              onPress={() =>
                router.navigate(
                  { pathname: "/(tabs)/admin/teams/[teamId]", params: { teamId: target.teamId } },
                  { withAnchor: true },
                )
              }
            />
          ) : null}
          {target?.type === "team_event" || target?.type === "child_event" ? (
            <Button
              label="Open event"
              testID="notice-open-event"
              onPress={() => routes.open(data)}
            />
          ) : null}
          {target?.type === "team_schedule" || target?.type === "child_schedule" ? (
            <Button
              label="Open schedule"
              testID="notice-open-schedule"
              onPress={() => routes.open(data)}
            />
          ) : null}
          {target?.type === "chat_report" ? (
            <Button
              label="Open report"
              testID="notice-open-report"
              onPress={() => routes.open(data)}
            />
          ) : null}
          {target?.type === "my_teams" ? (
            <Button
              label="Open my teams"
              testID="notice-open-teams"
              // Switch to Teams (NAVIGATE: a cross-tab `dismissTo` is a no-op), then pop its stack to the root.
              onPress={() => {
                router.navigate("/(tabs)/admin");
                router.dismissAll();
              }}
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
