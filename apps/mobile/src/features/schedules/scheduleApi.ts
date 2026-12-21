import {
  type AddEventsRequest as AddEventsRequestSchema,
  AddEventsResponse,
  type CancelEventRequest as CancelEventRequestSchema,
  type ChangeEventRequest as ChangeEventRequestSchema,
  ChildSchedulesResponse as ChildSchedulesSchema,
  ChildTeamSchedule as ChildTeamScheduleSchema,
  type DeleteEventRequest as DeleteEventRequestSchema,
  EventDetail,
  EventForm,
  EventVersionResponse,
  type HistoryEntry as HistoryEntrySchema,
  type PreviewPracticesRequest as PreviewPracticesRequestSchema,
  PreviewPracticesResponse,
  SeasonSchedule,
  type SeasonScheduleRow as SeasonScheduleRowSchema,
  SeasonScheduleSummary,
  TeamSchedule,
} from "@sm/contracts";
import { ApiError, isApiError, request } from "@/api/client";

/** The contracts export the zod schemas of these (and types for only some of them): the types are read off the schemas. */
type Out<S extends { _output: unknown }> = S["_output"];
export type AddEventsRequest = Out<typeof AddEventsRequestSchema>;
export type CancelEventRequest = Out<typeof CancelEventRequestSchema>;
export type ChangeEventRequest = Out<typeof ChangeEventRequestSchema>;
export type DeleteEventRequest = Out<typeof DeleteEventRequestSchema>;
export type PreviewPracticesRequest = Out<typeof PreviewPracticesRequestSchema>;
export type ChildSchedulesResponse = Out<typeof ChildSchedulesSchema>;
export type ChildTeamSchedule = Out<typeof ChildTeamScheduleSchema>;
export type HistoryEntry = Out<typeof HistoryEntrySchema>;
export type SeasonScheduleRow = Out<typeof SeasonScheduleRowSchema>;

const enc = encodeURIComponent;

/**
 * Whose view of a team's schedule a screen is (contracts/api.md "Endpoints"): the admin's (the org's season and team), the coach's
 * own team, or a guardian's child on a team. Every screen of 011 takes one, so the three event pages and three schedules share code.
 */
export type Scope =
  | { kind: "admin"; orgId: string; seasonId: string; divisionId: string; teamId: string }
  | { kind: "teams"; teamId: string }
  | {
      kind: "guardian";
      childId: string;
      teamId: string;
      /** The tab stack the page was opened in (015, ADR 0021); absent is Family (`kids`). */
      stack?: GuardianStack;
    };

/** The stacks a guardian's event page is reachable from: Family (`kids`), Home, Schedule and Chat (035: the event only, from a room). */
export type GuardianStack = "kids" | "home" | "schedule" | "chat";

/** The team's path under the API for this scope. */
export function teamPath(scope: Scope): string {
  switch (scope.kind) {
    case "admin":
      return `/v1/admin/orgs/${enc(scope.orgId)}/seasons/${enc(scope.seasonId)}/teams/${enc(scope.teamId)}`;
    case "teams":
      return `/v1/teams/${enc(scope.teamId)}`;
    case "guardian":
      return `/v1/children/${enc(scope.childId)}/teams/${enc(scope.teamId)}`;
  }
}

/**
 * A 404 on `/v1/children/{childId}/…` is "the caller lost this child" to the query client (it drops the child and says so). Here it can
 * also mean only "the child is off this team", which is this view's own lost-access sentence, so the child id is taken off the error.
 */
async function offTeam<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (isApiError(error) && error.childId !== null) {
      throw new ApiError(error.status, error.code, error.fields, null, error.conflict);
    }
    throw error;
  }
}

/** A team schedule; a guardian's also names the child. */
export type TeamScheduleData = Out<typeof TeamSchedule> | ChildTeamSchedule;

export type SeasonFilters = { divisionId: string | null; teamId: string | null; past: boolean };

/** The 011 endpoints. A 404 on a read is "no schedule access here" (hide the card) or lost access, as the caller decides. */
export const scheduleApi = {
  team: (scope: Scope, past: boolean): Promise<TeamScheduleData> => {
    const path = `${teamPath(scope)}/schedule${past ? "?past=true" : ""}`;
    return scope.kind === "guardian"
      ? offTeam(request("GET", path, { response: ChildTeamScheduleSchema }))
      : request("GET", path, { response: TeamSchedule });
  },
  event: (scope: Scope, eventId: string) => {
    const call = request("GET", `${teamPath(scope)}/events/${enc(eventId)}`, {
      response: EventDetail,
    });
    return scope.kind === "guardian" ? offTeam(call) : call;
  },
  form: (scope: Scope) => request("GET", `${teamPath(scope)}/event-form`, { response: EventForm }),
  preview: (scope: Scope, body: PreviewPracticesRequest) =>
    request("POST", `${teamPath(scope)}/events/preview`, {
      body,
      response: PreviewPracticesResponse,
    }),
  add: (scope: Scope, body: AddEventsRequest) =>
    request("POST", `${teamPath(scope)}/events`, { body, response: AddEventsResponse }),
  change: (scope: Scope, eventId: string, body: ChangeEventRequest) =>
    request("PATCH", `${teamPath(scope)}/events/${enc(eventId)}`, {
      body,
      response: EventVersionResponse,
    }),
  cancel: (scope: Scope, eventId: string, body: CancelEventRequest) =>
    request("POST", `${teamPath(scope)}/events/${enc(eventId)}/cancel`, {
      body,
      response: EventVersionResponse,
    }),
  remove: (scope: Scope, eventId: string, body: DeleteEventRequest) =>
    request("POST", `${teamPath(scope)}/events/${enc(eventId)}/delete`, { body }),
  season: (orgId: string, seasonId: string, filters: SeasonFilters, cursor?: string) => {
    const q = new URLSearchParams();
    if (filters.divisionId) q.set("divisionId", filters.divisionId);
    if (filters.teamId) q.set("teamId", filters.teamId);
    if (filters.past) q.set("past", "true");
    if (cursor) q.set("cursor", cursor);
    const query = q.toString();
    return request(
      "GET",
      `/v1/admin/orgs/${enc(orgId)}/seasons/${enc(seasonId)}/schedule${query ? `?${query}` : ""}`,
      { response: SeasonSchedule },
    );
  },
  summary: (orgId: string, seasonId: string) =>
    request("GET", `/v1/admin/orgs/${enc(orgId)}/seasons/${enc(seasonId)}/schedule/summary`, {
      response: SeasonScheduleSummary,
    }),
  childSchedules: (childId: string) =>
    offTeam(
      request("GET", `/v1/children/${enc(childId)}/schedules`, {
        response: ChildSchedulesSchema,
      }),
    ),
};
