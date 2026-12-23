import { z } from "zod";
import {
  CursorQuery,
  GuardianRole,
  IsoDate,
  IsoDateTime,
  Name,
  OpenInviteStatus,
  Relationship,
  Uuid,
} from "./common.js";

export const ChildSummary = z.object({
  id: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  preferredName: z.string().nullable(),
  myRole: GuardianRole,
  /** 0-based rank of this child among the caller's children by when the child was added; the app maps it to a fixed colour (wraps after six). */
  colorSlot: z.number().int().min(0),
});
export type ChildSummary = z.infer<typeof ChildSummary>;

export const ChildrenListResponse = z.object({ children: z.array(ChildSummary) });
export type ChildrenListResponse = z.infer<typeof ChildrenListResponse>;

export const GuardianView = z.object({
  guardianshipId: Uuid,
  adultId: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  /** null when the creator left the relationship blank (FR-033); render "Guardian". */
  relationship: Relationship.nullable(),
  role: GuardianRole,
  isMe: z.boolean(),
});
export type GuardianView = z.infer<typeof GuardianView>;

export const OpenInviteView = z.object({
  inviteId: Uuid,
  inviteeName: z.string(),
  relationship: Relationship,
  status: OpenInviteStatus,
  expiresAt: IsoDateTime,
});
export type OpenInviteView = z.infer<typeof OpenInviteView>;

export const ChildDetail = z.object({
  id: Uuid,
  firstName: z.string(),
  lastName: z.string(),
  preferredName: z.string().nullable(),
  dateOfBirth: IsoDate,
  myRole: GuardianRole,
  guardians: z.array(GuardianView),
  openInvites: z.array(OpenInviteView),
  limits: z.object({
    maxGuardiansAndInvites: z.number().int(),
    used: z.number().int(),
  }),
  can: z.object({
    invite: z.boolean(),
    removeGuardians: z.boolean(),
    handOff: z.boolean(),
    leave: z.boolean(),
  }),
});
export type ChildDetail = z.infer<typeof ChildDetail>;

export const CreateChildRequest = z.object({
  firstName: Name,
  lastName: Name,
  preferredName: Name.nullable().optional(),
  dateOfBirth: IsoDate,
  myRelationship: Relationship.nullable().optional(),
});
export type CreateChildRequest = z.infer<typeof CreateChildRequest>;

export const CreateChildResponse = z.object({ child: ChildDetail });
export type CreateChildResponse = z.infer<typeof CreateChildResponse>;

export const UpdateChildRequest = z
  .object({
    firstName: Name.optional(),
    lastName: Name.optional(),
    preferredName: Name.nullable().optional(),
    dateOfBirth: IsoDate.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "at least one field" });
export type UpdateChildRequest = z.infer<typeof UpdateChildRequest>;

export const ChildIdParams = z.object({ childId: Uuid });
export const ActivityQuery = CursorQuery;

export const ActivityActor = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("adult"), name: z.string(), isMe: z.boolean() }),
  z.object({ kind: z.literal("system") }),
  /** 009: the organization, for placements and removals (never an admin's name). */
  z.object({ kind: z.literal("org"), name: z.string() }),
]);
export type ActivityActor = z.infer<typeof ActivityActor>;

export const ActivityChange = z.union([
  /** Sensitive fields (dateOfBirth): flag only, never values (FR-027). */
  z.object({ field: z.string(), changed: z.literal(true) }),
  z.object({
    field: z.string(),
    before: z.string().nullable().optional(),
    after: z.string().nullable().optional(),
  }),
]);
export type ActivityChange = z.infer<typeof ActivityChange>;

export const ActivityItem = z.object({
  id: z.string(),
  at: IsoDateTime,
  actor: ActivityActor,
  action: z.string(),
  changes: z.array(ActivityChange).optional(),
  subject: z.object({ name: z.string() }).nullable().optional(),
  /** 009: registration actions only. */
  registration: z
    .object({
      orgName: z.string(),
      seasonName: z.string(),
      divisionName: z.string().nullable(),
      fromDivisionName: z.string().nullable(),
      /** 010: the API sends both; null on 009 actions. */
      teamName: z.string().nullable(),
      fromTeamName: z.string().nullable(),
      /** 048: when an emergency page was opened; null on every other action. */
      openedAt: IsoDateTime.nullable().optional(),
    })
    .nullable()
    .optional(),
});
export type ActivityItem = z.infer<typeof ActivityItem>;

export const ActivityResponse = z.object({
  items: z.array(ActivityItem),
  nextCursor: z.string().nullable(),
});
export type ActivityResponse = z.infer<typeof ActivityResponse>;
