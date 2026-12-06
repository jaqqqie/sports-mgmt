/**
 * [T098] The guardian's schedule keys sit under `queryKeys.child(childId)`, so what drops a child (`handleChildGone`, `LeaveAction`:
 * `removeQueries` on that key) drops its Next boxes, team schedule and events too; a schedule write invalidates them for every child
 * by predicate, and leaves the child's profile entry alone.
 */
import { describe, expect, it } from "@jest/globals";
import { QueryClient } from "@tanstack/react-query";
import { isChildScheduleKey, queryKeys } from "@/api/keys";
import { handleChildGone } from "@/api/query-client";
import { refreshSchedules } from "@/features/schedules/useTeamSchedule";

const A = "c1000000-0000-4000-8000-000000000001";
const B = "c1000000-0000-4000-8000-000000000002";
const TEAM = "7e000000-0000-4000-8000-000000000001";
const EVENT = "e0000000-0000-4000-8000-000000000001";

const keysOf = (child: string) => [
  queryKeys.childSchedules(child),
  queryKeys.childTeamSchedule(child, TEAM, false),
  queryKeys.childTeamSchedule(child, TEAM, true),
  queryKeys.childEvent(child, TEAM, EVENT),
];
function seeded() {
  const client = new QueryClient();
  for (const child of [A, B]) {
    client.setQueryData(queryKeys.child(child), { id: child, firstName: "Leo" });
    for (const key of keysOf(child)) client.setQueryData(key, { child });
  }
  return client;
}

describe("[T098] guardian schedule keys", () => {
  it("every one sits under the child's own key, and the predicate matches exactly them", () => {
    for (const key of keysOf(A)) {
      expect(key.slice(0, 2)).toEqual([...queryKeys.child(A)]);
      expect(isChildScheduleKey(key)).toBe(true);
    }
    expect(isChildScheduleKey(queryKeys.child(A))).toBe(false);
    expect(isChildScheduleKey(queryKeys.childActivity(A))).toBe(false);
    expect(isChildScheduleKey(queryKeys.children)).toBe(false);
    expect(isChildScheduleKey(queryKeys.myTeam(TEAM))).toBe(false);
  });

  it("handleChildGone drops that child's schedule entries and keeps the other child's", () => {
    const client = seeded();
    handleChildGone(client, A);
    for (const key of keysOf(A)) expect(client.getQueryData(key)).toBeUndefined();
    for (const key of keysOf(B)) expect(client.getQueryData(key)).toBeDefined();
  });

  it("a schedule write invalidates the schedule entries of every child, not the profile", async () => {
    const client = seeded();
    await refreshSchedules(client, { kind: "teams", teamId: TEAM });
    for (const child of [A, B]) {
      for (const key of keysOf(child)) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
      expect(client.getQueryState(queryKeys.child(child))?.isInvalidated).toBe(false);
    }
  });
});
