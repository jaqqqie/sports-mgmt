import type { NoticeItem } from "@sm/contracts";
import { FIELD_LABELS, possessive, relationshipLabel } from "@sm/domain";

/** "first name and date of birth": names of changed fields only, never values (FR-027). */
function fieldList(fields: readonly string[] | undefined): string {
  const labels = (fields ?? []).map((f) => FIELD_LABELS[f]).filter((l): l is string => !!l);
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0] as string;
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/** Who did it: the operator is "The Sports app team" (FR-015). */
function adminActor(n: NoticeItem): string {
  if (n.params.actorKind === "operator") return "The Sports app team";
  return n.params.actorName ?? "Someone";
}

function enrolledWith(method: NoticeItem["params"]["method"]): string {
  if (method === "passkey") return " with a passkey";
  if (method === "totp") return " with an authenticator app";
  return "";
}

function mfaResetSentence(n: NoticeItem): string {
  const actor = adminActor(n);
  if (n.audience === "subject") {
    return `${actor} reset your second sign-in step for Admin. You'll set up a new one next time you open Admin.`;
  }
  return `${actor} reset the second sign-in step for ${n.params.subjectName ?? "an admin"}.`;
}

function renamedSentence(noun: string, n: NoticeItem): string {
  const { oldName, newName } = n.params;
  const actor = adminActor(n);
  if (oldName && newName) return `${actor} renamed the ${noun} from ${oldName} to ${newName}.`;
  if (newName) return `${actor} renamed the ${noun} to ${newName}.`;
  return `${actor} renamed the ${noun}.`;
}

/**
 * The notice as one plain sentence (FR-024), built from the names the notice carries (snapshots, so a
 * removed guardian can still read theirs, FR-025). `audience` says who the reader is:
 * `subject` = the person it is about ("you"), `managing` = the managing guardian, `guardian` = the others.
 */
export function noticeSentence(n: NoticeItem): string {
  const actor = n.params.actorName ?? "Someone";
  const subject = n.params.subjectName ?? "Someone";
  const child = n.params.childFirstName ?? "the child";
  const forYou = n.audience === "subject";
  const org = n.params.orgName ?? "an organization";
  switch (n.kind) {
    case "child_updated": {
      const fields = fieldList(n.params.changedFields);
      return fields
        ? `${actor} changed ${possessive(child)} ${fields}.`
        : `${actor} updated ${possessive(child)} details.`;
    }
    case "invite_sent":
      return `${actor} invited ${subject} to be a guardian of ${child}.`;
    case "invite_revoked":
      return `${actor} cancelled the invite for ${subject}.`;
    case "invite_accepted":
      return `${actor} accepted the invite to be a guardian of ${child}. It is waiting for confirmation.`;
    case "invite_declined":
      // `decline_invite` sends the invitee's name as `subjectName` (no actorName): that is who declined.
      return `${n.params.subjectName ?? n.params.actorName ?? "Someone"} declined the invite to be a guardian of ${child}.`;
    case "acceptance_awaiting_confirmation": {
      if (forYou) {
        return `You accepted the invite for ${child}. You’ll get access once the managing guardian confirms it’s you.`;
      }
      const rel = n.params.relationship
        ? ` ${relationshipLabel(n.params.relationship).toLowerCase()}`
        : "";
      return `${actor} accepted an invite to be ${possessive(child)}${rel}. Confirm that it’s the person who was invited.`;
    }
    case "acceptance_confirmed":
      return forYou
        ? `${actor} confirmed you as a guardian of ${child}. You now have access.`
        : `${subject} is now a guardian of ${child}.`;
    case "acceptance_rejected":
      return forYou
        ? `Your invite to be a guardian of ${child} wasn’t confirmed.`
        : `${possessive(subject)} invite to be a guardian of ${child} wasn’t confirmed.`;
    case "guardian_removed":
      return forYou
        ? `${actor} removed you as a guardian of ${child}.`
        : `${actor} removed ${subject} as a guardian of ${child}.`;
    case "guardian_left":
      return `${actor} left as a guardian of ${child}.`;
    case "managing_handed_off":
      return forYou
        ? `${actor} made you the managing guardian of ${child}. You can now invite, remove and confirm guardians.`
        : `${actor} made ${subject} the managing guardian of ${child}.`;
    case "admin_invite_sent":
      return `${adminActor(n)} invited ${subject} to be an admin of ${org}.`;
    case "admin_invite_revoked":
      return `${adminActor(n)} cancelled the admin invite for ${subject}.`;
    case "admin_invite_declined":
      return `${n.params.subjectName ?? n.params.actorName ?? "Someone"} declined the admin invite for ${org}.`;
    case "admin_acceptance_awaiting_confirmation":
      return forYou
        ? `You accepted the admin invite for ${org}. You’ll become an admin once an admin confirms it’s you.`
        : `${adminActor(n)} accepted the admin invite for ${org}. Confirm that it’s the person who was invited.`;
    case "admin_acceptance_confirmed":
      return forYou
        ? `${adminActor(n)} confirmed you as an admin of ${org}. You’ll set up your second sign-in step next time you open Admin.`
        : `${subject} is now an admin of ${org}.`;
    case "admin_acceptance_rejected":
      return forYou
        ? `Your admin invite for ${org} wasn’t confirmed.`
        : `${possessive(subject)} admin invite for ${org} wasn’t confirmed.`;
    case "admin_joined":
      return `${n.params.subjectName ?? adminActor(n)} joined ${org} as an admin.`;
    case "admin_removed":
      return forYou
        ? `${adminActor(n)} removed you as an admin of ${org}.`
        : `${adminActor(n)} removed ${subject} as an admin of ${org}.`;
    case "admin_left":
      return `${n.params.subjectName ?? adminActor(n)} left as an admin of ${org}.`;
    case "admin_restored":
      return forYou
        ? `${adminActor(n)} restored you as an admin of ${org}.`
        : `${adminActor(n)} restored ${subject} as an admin of ${org}.`;
    case "admin_mfa_enrolled":
      return `${n.params.subjectName ?? adminActor(n)} set up a second sign-in step${enrolledWith(n.params.method)}.`;
    case "admin_mfa_reset":
      return mfaResetSentence(n);
    case "admin_mfa_locked_out":
      return `${n.params.subjectName ?? adminActor(n)} was locked out of Admin for a few minutes after too many wrong tries.`;
    case "org_renamed":
      return renamedSentence("organization", n);
    case "league_renamed":
      return renamedSentence("league", n);
    case "possible_duplicate_child":
      return `${child} may be a duplicate of a child you already added: same name and date of birth. Merging comes later.`;
  }
}

/** Extra line for the notice detail, when the kind has one. */
export function noticeNote(n: NoticeItem): string | null {
  if (n.kind === "guardian_removed" && n.audience === "subject") {
    return "If you think this is a mistake, a review by an organization will be possible in a later release. Until then, the managing guardian can invite you again.";
  }
  if (n.kind === "admin_removed" && n.audience === "subject") {
    return "If you think this is a mistake, ask another admin of the organization to invite you again.";
  }
  return null;
}
