import type { ContactKind } from "./inviteContact";

/**
 * What an admin has typed in Invite staff, step 2, kept above the screen (per org) so that Back to step 1 and Next again
 * keeps it (navigation contract: "Back to step 1 keeps what was typed"). Step 1 starts every flow clean; a successful
 * create, Cancel and step 1's Cancel clear it. Choosing a different role in step 1 resets what belongs to the role (the
 * team, the position and the client id) and keeps the person's name and contact.
 */
export type InviteDraft = {
  roleKey: string;
  /** The client id of the form, kept so a retry after Back is still a replay (FR-022). */
  inviteId: string | null;
  name: string;
  kind: ContactKind;
  contact: string;
  seasonId: string;
  teamId: string;
  position: "head" | "assistant" | null;
};

const drafts = new Map<string, InviteDraft>();

export const getInviteDraft = (orgId: string): InviteDraft | undefined => drafts.get(orgId);
export const saveInviteDraft = (orgId: string, draft: InviteDraft): void => {
  drafts.set(orgId, draft);
};
/** Test seam: drops every org's draft. */
export const resetInviteDrafts = (): void => drafts.clear();
export const clearInviteDraft = (orgId: string): void => {
  drafts.delete(orgId);
};

/** Step 1's Next: a draft of another role keeps the person and drops the role-specific fields. */
export function chooseDraftRole(orgId: string, roleKey: string): void {
  const draft = drafts.get(orgId);
  if (!draft || draft.roleKey === roleKey) return;
  drafts.set(orgId, {
    ...draft,
    roleKey,
    inviteId: null,
    seasonId: "",
    teamId: "",
    position: null,
  });
}

/** Whether anything was typed (the name or the contact). */
export const isTyped = (draft: Pick<InviteDraft, "name" | "contact">): boolean =>
  draft.name !== "" || draft.contact !== "";
