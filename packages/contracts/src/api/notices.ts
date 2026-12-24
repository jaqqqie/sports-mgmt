import { z } from "zod";
import { CursorQuery, IsoDate, IsoDateTime, Relationship, Uuid } from "./common.js";
import { MfaMethod } from "./mfa-history.js";
import { CancelReason, EventKind, TimeOfDay } from "./schedules.js";
import { TeamPosition } from "./staff.js";

export const NOTICE_KINDS = [
  "child_updated",
  "invite_sent",
  "invite_revoked",
  "invite_accepted",
  "invite_declined",
  "acceptance_awaiting_confirmation",
  "acceptance_confirmed",
  "acceptance_rejected",
  "guardian_removed",
  "guardian_left",
  "managing_handed_off",
  "possible_duplicate_child",
  "admin_invite_sent",
  "admin_invite_revoked",
  "admin_invite_declined",
  "admin_acceptance_awaiting_confirmation",
  "admin_acceptance_confirmed",
  "admin_acceptance_rejected",
  "admin_joined",
  "admin_removed",
  "admin_left",
  "admin_restored",
  "admin_mfa_enrolled",
  "admin_mfa_reset",
  "admin_mfa_locked_out",
  "org_renamed",
  "league_renamed",
  "staff_confirmed",
  "staff_assigned",
  "staff_position_changed",
  "staff_unassigned",
  "staff_removed",
  "staff_invite_rejected",
  "staff_role_removed",
  "org_league_changed",
  "registration_made",
  "registration_withdrawn",
  "registration_placed",
  "registration_moved",
  "registration_removed",
  "registration_team_put_on",
  "registration_team_moved",
  "registration_team_taken_off",
  "schedule_event_added",
  "schedule_event_changed",
  "schedule_event_cancelled",
  "schedule_event_removed",
  "staff_schedule_event_added",
  "staff_schedule_event_changed",
  "staff_schedule_event_cancelled",
  "staff_schedule_event_removed",
  "admin_chat_post_reported",
  "chat_report_closed",
  "staff_chat_report_closed",
  "admin_chat_report_closed",
  "waitlist_joined",
  "waitlist_left",
  "place_offered",
  "place_offer_taken_back",
  "waitlist_removed",
  // 051: our decision on a league or club.
  "admin_approved",
  "admin_declined",
] as const;
export const NoticeKind = z.enum(NOTICE_KINDS);
export type NoticeKind = z.infer<typeof NoticeKind>;

export const NoticeAudience = z.enum(["managing", "guardian", "subject", "admin"]);
export type NoticeAudience = z.infer<typeof NoticeAudience>;

/** Allowed keys only (data-model §3.8). Strict so denied keys never validate. */
export const NoticeParams = z.strictObject({
  actorName: z.string().optional(),
  childFirstName: z.string().optional(),
  subjectName: z.string().optional(),
  relationship: Relationship.optional(),
  changedFields: z.array(z.string()).optional(),
  orgName: z.string().optional(),
  leagueName: z.string().optional(),
  oldName: z.string().optional(),
  newName: z.string().optional(),
  method: MfaMethod.optional(),
  actorKind: z.enum(["adult", "operator"]).optional(),
  /** `null` on `staff_removed` from Remove from staff (several roles, no single label). */
  roleLabel: z.string().nullable().optional(),
  teamName: z.string().optional(),
  seasonName: z.string().optional(),
  positionLabel: z.string().optional(),
  /** The place's key, so the app never tells head from assistant by its label. Absent on older notices. */
  position: TeamPosition.nullable().optional(),
  /** True when the notice is about the admin role. Absent on older notices: 002's sentence. */
  isAdminRole: z.boolean().optional(),
  /** 007: on `staff_confirmed` notices written before 026, whether the role needed the second sign-in step. History only. */
  needsMfa: z.boolean().optional(),
  /** 007: true when the acting admin never belonged to the recipient's org; `actorName` is then absent. */
  actorElsewhere: z.boolean().optional(),
  /** 007: on an org-wide `staff_confirmed`, "org". Absent on 006's team notices. */
  scope: z.enum(["org", "team"]).optional(),
  /** 009: the division on `registration_placed` and `registration_moved`. */
  divisionName: z.string().optional(),
  /** 050: the offer's last day, on `place_offered`. */
  offerUntil: IsoDate.optional(),
  /** 010: the team left, on `registration_team_moved` and on `registration_moved` from a team. */
  fromTeamName: z.string().optional(),
  /** 011: schedule notices. */
  actorRoleLabel: z.string().optional(),
  eventKind: EventKind.optional(),
  eventDate: IsoDate.optional(),
  startTime: TimeOfDay.optional(),
  opponent: z.string().optional(),
  eventCount: z.number().int().min(1).optional(),
  cancelReason: CancelReason.optional(),
  cancelReasonText: z.string().optional(),
  changes: z
    .strictObject({
      fields: z
        .array(
          z.enum([
            "date",
            "startTime",
            "endTime",
            "arriveTime",
            "location",
            "opponent",
            "homeAway",
          ]),
        )
        .min(1),
      was: z.record(z.string(), z.string().nullable()),
      now: z.record(z.string(), z.string().nullable()),
    })
    .optional(),
  childFirstNames: z.array(z.string()).min(1).optional(),
  /** 025: on staff_confirmed and admin_acceptance_confirmed, the head place was taken so the person joined as assistant. */
  headTaken: z.boolean().optional(),
  /** 051: why we declined, on `admin_declined`. */
  reason: z.string().optional(),
});
export type NoticeParams = z.infer<typeof NoticeParams>;

export const NoticeTarget = z.discriminatedUnion("type", [
  z.object({ type: z.literal("child"), childId: Uuid }),
  z.object({ type: z.literal("admin_org"), organizationId: Uuid }),
  /** 006: computed at read time; the app opens (tabs)/teams/[teamId] or (tabs)/teams. */
  z.object({ type: z.literal("my_team"), teamId: Uuid }),
  z.object({ type: z.literal("my_teams") }),
  /** 011: computed at read time (app.schedule_notice_target). */
  z.object({ type: z.literal("team_event"), teamId: Uuid, eventId: Uuid }),
  z.object({ type: z.literal("team_schedule"), teamId: Uuid }),
  z.object({ type: z.literal("child_event"), childId: Uuid, teamId: Uuid, eventId: Uuid }),
  z.object({ type: z.literal("child_schedule"), childId: Uuid, teamId: Uuid }),
  /** 012: the admin opens the report page. */
  z.object({ type: z.literal("chat_report"), organizationId: Uuid, reportId: Uuid }),
  z.object({ type: z.literal("none") }),
]);
export type NoticeTarget = z.infer<typeof NoticeTarget>;

export const NoticeItem = z.object({
  id: Uuid,
  kind: NoticeKind,
  audience: NoticeAudience,
  createdAt: IsoDateTime,
  readAt: IsoDateTime.nullable(),
  childId: Uuid.nullable(),
  inviteId: Uuid.nullable(),
  organizationId: Uuid.nullable(),
  adminInviteId: Uuid.nullable(),
  params: NoticeParams,
  target: NoticeTarget,
  /** 011: the API always sends it; absent reads as false. */
  urgent: z.boolean().optional(),
});
export type NoticeItem = z.infer<typeof NoticeItem>;

export const NoticesQuery = CursorQuery;
/** 011: unread urgent notices pinned on the first page. */
export const PINNED_NOTICES_MAX = 20;
export const NoticesResponse = z.object({
  /** First page only: urgent and unread, newest first. `items` exclude exactly these rows. */
  pinned: z.array(NoticeItem).max(PINNED_NOTICES_MAX).optional(),
  items: z.array(NoticeItem),
  nextCursor: z.string().nullable(),
});
export type NoticesResponse = z.infer<typeof NoticesResponse>;
export const NoticeIdParams = z.object({ noticeId: Uuid });
