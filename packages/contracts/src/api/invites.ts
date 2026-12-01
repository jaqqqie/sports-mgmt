import { z } from "zod";
import { ChildDetail } from "./children.js";
import { IsoDateTime, Name, PhoneE164, Relationship, Uuid } from "./common.js";

export const InviteContact = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("email"), value: z.email() }),
  z.object({ kind: z.literal("phone"), value: PhoneE164 }),
]);
export type InviteContact = z.infer<typeof InviteContact>;

export const CreateInviteRequest = z.object({
  inviteeName: Name,
  relationship: Relationship,
  contact: InviteContact,
});
export type CreateInviteRequest = z.infer<typeof CreateInviteRequest>;

export const InviteView = z.object({
  inviteId: Uuid,
  inviteeName: z.string(),
  relationship: Relationship,
  status: z.literal("pending"),
  expiresAt: IsoDateTime,
});

export const CreateInviteResponse = z.object({
  invite: InviteView,
  inviteUrl: z.url(),
  shareMessage: z.string(),
});
export type CreateInviteResponse = z.infer<typeof CreateInviteResponse>;

export const ReshareResponse = z.object({
  inviteUrl: z.url(),
  shareMessage: z.string(),
  expiresAt: IsoDateTime,
});
export type ReshareResponse = z.infer<typeof ReshareResponse>;

export const InviteIdParams = z.object({ inviteId: Uuid });

export const TokenRequest = z.object({ token: z.string().min(1).max(512) });
export type TokenRequest = z.infer<typeof TokenRequest>;
export const LookupRequest = TokenRequest;
export const AcceptRequest = TokenRequest;
export const DeclineRequest = TokenRequest;

export const LookupResponse = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("valid"),
    inviteId: Uuid,
    inviterFirstName: z.string(),
    childFirstName: z.string(),
    relationship: Relationship,
  }),
  z.object({ state: z.literal("invalid") }),
  z.object({ state: z.literal("already_guardian") }),
  z.object({ state: z.literal("own_invite") }),
]);
export type LookupResponse = z.infer<typeof LookupResponse>;

export const AcceptResponse = z.object({
  state: z.enum(["awaiting_confirmation", "already_guardian"]),
});
export type AcceptResponse = z.infer<typeof AcceptResponse>;

export const AcceptanceResponse = z.object({
  inviteId: Uuid,
  inviteeName: z.string(),
  relationship: Relationship,
  intendedContact: z.object({ kind: z.enum(["email", "phone"]), value: z.string() }),
  accepter: z.object({ firstName: z.string(), lastName: z.string(), email: z.string() }),
  acceptedAt: IsoDateTime,
  expiresAt: IsoDateTime,
});
export type AcceptanceResponse = z.infer<typeof AcceptanceResponse>;

export const ConfirmResponse = z.object({ child: ChildDetail });
export type ConfirmResponse = z.infer<typeof ConfirmResponse>;
