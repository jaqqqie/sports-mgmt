import type { ChildDetail, ChildrenListResponse } from "@sm/contracts";
import type { QueryClient } from "@tanstack/react-query";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { isChildScheduleKey, queryKeys } from "@/api/keys";
import { retryTransient } from "@/features/common/errors";
import { type Scope, scheduleApi, type TeamScheduleData } from "./scheduleApi";

/** The query key of a team's schedule for this caller (contracts "The path of each new key"). */
export function scheduleKey(scope: Scope, past: boolean) {
  switch (scope.kind) {
    case "admin":
      return queryKeys.adminTeamSchedule(scope.orgId, scope.seasonId, scope.teamId, past);
    case "teams":
      return queryKeys.coachTeamSchedule(scope.teamId, past);
    case "guardian":
      return queryKeys.childTeamSchedule(scope.childId, scope.teamId, past);
  }
}

export function eventKey(scope: Scope, eventId: string) {
  switch (scope.kind) {
    case "admin":
      return queryKeys.adminEvent(scope.orgId, scope.seasonId, scope.teamId, eventId);
    case "teams":
      return queryKeys.coachEvent(scope.teamId, eventId);
    case "guardian":
      return queryKeys.childEvent(scope.childId, scope.teamId, eventId);
  }
}

export function formKey(scope: Scope) {
  return scope.kind === "admin"
    ? queryKeys.adminEventForm(scope.orgId, scope.seasonId, scope.teamId)
    : queryKeys.coachEventForm(scope.teamId);
}

/**
 * A team's schedule (`GET …/schedule`). `past` adds the ended events (`Show past`); the previous answer stays up while the longer one
 * loads. A 404 is read by the caller: the card hides, a full page says access is gone.
 */
export function useTeamSchedule(
  scope: Scope,
  past: boolean,
  enabled = true,
  every: number | false = false,
) {
  return useQuery({
    queryKey: scheduleKey(scope, past),
    queryFn: () => scheduleApi.team(scope, past),
    enabled,
    retry: retryTransient,
    placeholderData: keepPreviousData,
    refetchInterval: every,
  });
}

/**
 * After an event is added, changed, cancelled or deleted: everything that shows it is stale (the event, the team's schedule, the
 * season's list and its summary, the guardians' Next boxes). The event's own key is left to the caller when it is the one going away.
 */
export async function refreshSchedules(
  queryClient: QueryClient,
  scope: Scope,
  { event }: { event?: string } = {},
): Promise<void> {
  const keys: (readonly unknown[])[] = [queryKeys.coachTeamScheduleAll(scope.teamId)];
  if (scope.kind === "admin") {
    keys.push(
      queryKeys.adminTeamScheduleAll(scope.orgId, scope.seasonId, scope.teamId),
      queryKeys.adminSeasonScheduleAll(scope.orgId, scope.seasonId),
      queryKeys.adminScheduleSummary(scope.orgId, scope.seasonId),
    );
    if (event) keys.push(queryKeys.adminEvent(scope.orgId, scope.seasonId, scope.teamId, event));
  } else if (event && scope.kind === "teams") keys.push(queryKeys.coachEvent(scope.teamId, event));
  await Promise.all([
    ...keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    queryClient.invalidateQueries({ predicate: (query) => isChildScheduleKey(query.queryKey) }),
  ]);
}

/**
 * A guardian's child's first name for a sentence, read from what the app already holds (the team schedule, the child's profile, the
 * Kids list); never fetched. `undefined` when none is cached (a notice opened the page cold).
 */
export function cachedChildName(queryClient: QueryClient, scope: Scope): string | undefined {
  if (scope.kind !== "guardian") return undefined;
  const schedule = queryClient.getQueryData<TeamScheduleData>(scheduleKey(scope, false));
  if (schedule && "child" in schedule) return schedule.child.firstName;
  const detail = queryClient.getQueryData<ChildDetail>(queryKeys.child(scope.childId));
  if (detail) return detail.preferredName || detail.firstName;
  return queryClient
    .getQueryData<ChildrenListResponse>(queryKeys.children)
    ?.children.find((c) => c.id === scope.childId)?.firstName;
}
