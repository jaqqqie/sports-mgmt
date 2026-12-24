import type { NoticeItem } from "@sm/contracts";
import {
  chatNoticeSentence,
  FIELD_LABELS,
  formatShortDate,
  possessive,
  relationshipLabel,
  scheduleNoticeSentence,
  withArticle,
} from "@sm/domain";

/** "first name and date of birth": names of changed fields only, never values (FR-027). */
function fieldList(fields: readonly string[] | undefined): string {
  const labels = (fields ?? []).map((f) => FIELD_LABELS[f]).filter((l): l is string => !!l);
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0] as string;
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/**
 * Who did it: the operator is "The Sports app team" (FR-015); an admin of another club, whose name stays in their own
 * club, is "An admin of another organization" (007, one person's second step serves every club they hold a role in).
 */
function adminActor(n: NoticeItem): string {
  if (n.params.actorElsewhere === true) return "An admin of another organization";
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
    return `${actor} reset your second sign-in step for Admin.`;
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

/** 008: the operator put an org in, took it out of, or moved it between leagues; which names are present decides. */
function leagueChangedSentence(n: NoticeItem): string {
  const { oldName, newName } = n.params;
  const actor = adminActor(n);
  const org = n.params.orgName ?? "an organization";
  if (oldName && newName) return `${actor} moved ${org} from ${oldName} to ${newName}.`;
  if (newName) return `${actor} added ${org} to ${newName}.`;
  if (oldName) return `${actor} took ${org} out of ${oldName}.`;
  return `${actor} changed the league of ${org}.`;
}

const lower = (s: string): string => s.toLowerCase();

/** The role's own word for the invite ("coach"), only when the notice is about a role other than the admin role. */
function otherRole(n: NoticeItem): string | null {
  const label = n.params.roleLabel;
  return label && n.params.isAdminRole === false ? lower(label) : null;
}

/** " (Fall 2027)", or nothing when the notice carries no season. */
const inSeason = (n: NoticeItem): string =>
  n.params.seasonName ? ` (${n.params.seasonName})` : "";

/**
 * Where a person is, in the contracts' phrase rule ("Staff notices"): a head position reads "head coach of 5th Navy", any other
 * position "an assistant on 3rd–4th Navy", and a role with no positions "a team manager on 3rd–4th Navy". The notice carries the
 * position's key (`position`), never read from the label.
 */
function placeOn(n: NoticeItem): string {
  const team = n.params.teamName ?? "a team";
  const position = n.params.positionLabel;
  if (!position) return `${withArticle(lower(n.params.roleLabel ?? "staff"))} on ${team}`;
  return n.params.position === "head"
    ? `${lower(position)} of ${team}`
    : `${withArticle(lower(position))} on ${team}`;
}

/** The seven `staff_*` kinds: always for the person themselves (`audience: "subject"`). */
function staffSentence(n: NoticeItem): string {
  const actor = n.params.actorName ?? "Someone";
  const org = n.params.orgName ?? "an organization";
  const role = lower(n.params.roleLabel ?? "staff");
  switch (n.kind) {
    case "staff_confirmed":
      if (n.params.teamName) {
        const taken =
          n.params.headTaken === true
            ? " The head place was already taken, so you joined as an assistant."
            : "";
        return `You’re now ${placeOn(n)}${inSeason(n)}.${taken}`;
      }
      // An org-wide role (007) says so with `scope`; a team role accepted with no team (archived) says "not on a team yet".
      if (n.params.scope === "org") {
        return `You’re now ${role} of ${org}.`;
      }
      return `You’re now ${withArticle(role)} of ${org}. You’re not on a team yet.`;
    case "staff_role_removed":
      return `${actor} removed you as ${role} of ${org}.`;
    case "staff_assigned":
      return `${actor} added you as ${placeOn(n)}${inSeason(n)}.`;
    case "staff_position_changed":
      return `You're now ${placeOn(n)}${inSeason(n)}.`;
    case "staff_unassigned":
      return `${actor} removed you from ${n.params.teamName ?? "a team"}${inSeason(n)}. You're still on staff at ${org}.`;
    case "staff_removed":
      return `${actor} removed you from the staff of ${org}.`;
    default:
      return `Your ${role} invite for ${org} was closed. Ask an admin for a new invite.`;
  }
}

/** The 002 admin-side kinds about a team role (contracts "Admin-side notices"), or null to use 002's sentence. */
function staffRoleAdminSentence(n: NoticeItem, subject: string, org: string): string | null {
  const role = otherRole(n);
  if (!role) return null;
  switch (n.kind) {
    case "admin_invite_sent":
      return `${adminActor(n)} invited ${subject} to be ${n.params.teamName ? `${placeOn(n)}${inSeason(n)}` : withArticle(role)}.`;
    case "admin_invite_revoked":
      return `${adminActor(n)} cancelled the ${role} invite for ${subject}.`;
    case "admin_invite_declined":
      return `${n.params.subjectName ?? n.params.actorName ?? "Someone"} declined the ${role} invite for ${org}.`;
    case "admin_acceptance_awaiting_confirmation":
      return `${adminActor(n)} accepted the ${role} invite for ${org}.`;
    case "admin_acceptance_confirmed":
      return `${subject} is now ${n.params.teamName ? `${placeOn(n)}${inSeason(n)}` : `${withArticle(role)} of ${org}`}.${
        n.params.headTaken === true
          ? " The head place was already taken, so they joined as an assistant."
          : ""
      }`;
    case "admin_acceptance_rejected":
      return `${possessive(subject)} ${role} invite for ${org} was closed.`;
    default:
      return null;
  }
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
  const season = n.params.seasonName ?? "the season";
  const division = n.params.divisionName ?? "a division";
  const forRole = staffRoleAdminSentence(n, subject, org);
  if (forRole) return forRole;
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
      return `${actor} accepted the invite to be a guardian of ${child}.`;
    case "invite_declined":
      // `decline_invite` sends the invitee's name as `subjectName` (no actorName): that is who declined.
      return `${n.params.subjectName ?? n.params.actorName ?? "Someone"} declined the invite to be a guardian of ${child}.`;
    case "acceptance_awaiting_confirmation": {
      if (forYou) {
        return `You accepted the invite for ${child}.`;
      }
      const rel = n.params.relationship
        ? ` ${relationshipLabel(n.params.relationship).toLowerCase()}`
        : "";
      return `${actor} accepted an invite to be ${possessive(child)}${rel}.`;
    }
    case "acceptance_confirmed":
      return forYou
        ? `You’re now a guardian of ${child}.`
        : `${subject} is now a guardian of ${child}.`;
    case "acceptance_rejected":
      return forYou
        ? `Your invite to be a guardian of ${child} was closed. Ask for a new invite if you still need access.`
        : `${possessive(subject)} invite to be a guardian of ${child} was closed. Send a new invite if they still need access.`;
    case "guardian_removed":
      return forYou
        ? `${actor} removed you as a guardian of ${child}.`
        : `${actor} removed ${subject} as a guardian of ${child}.`;
    case "guardian_left":
      return `${actor} left as a guardian of ${child}.`;
    case "managing_handed_off":
      return forYou
        ? `${actor} made you the managing guardian of ${child}. You can now invite and remove guardians.`
        : `${actor} made ${subject} the managing guardian of ${child}.`;
    case "admin_invite_sent":
      return `${adminActor(n)} invited ${subject} to be an admin of ${org}.`;
    case "admin_invite_revoked":
      return `${adminActor(n)} cancelled the admin invite for ${subject}.`;
    case "admin_invite_declined":
      return `${n.params.subjectName ?? n.params.actorName ?? "Someone"} declined the admin invite for ${org}.`;
    case "admin_acceptance_awaiting_confirmation":
      return forYou
        ? `You accepted the admin invite for ${org}.`
        : `${adminActor(n)} accepted the admin invite for ${org}.`;
    case "admin_acceptance_confirmed":
      return forYou ? `You’re now an admin of ${org}.` : `${subject} is now an admin of ${org}.`;
    case "admin_acceptance_rejected":
      return forYou
        ? `Your admin invite for ${org} was closed. Ask for a new invite if you still need access.`
        : `${possessive(subject)} admin invite for ${org} was closed.`;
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
    case "org_league_changed":
      return leagueChangedSentence(n);
    case "staff_confirmed":
    case "staff_assigned":
    case "staff_position_changed":
    case "staff_unassigned":
    case "staff_removed":
    case "staff_role_removed":
    case "staff_invite_rejected":
      return staffSentence(n);
    case "waitlist_joined":
      return `${actor} put ${child} on the waitlist for ${division}, ${season} with ${org}.`;
    case "waitlist_left":
      return `${actor} took ${child} off the waitlist for ${division}, ${season} with ${org}.`;
    case "place_offered":
      return `${org} offered ${child} a place in ${division} for ${season}.${
        n.params.offerUntil ? ` Finish sign-up by ${formatShortDate(n.params.offerUntil)}.` : ""
      }`;
    case "place_offer_taken_back":
      return `${org} took back the place it offered ${child} in ${division} for ${season}.`;
    case "waitlist_removed":
      return `${org} removed ${child} from the waitlist for ${division}, ${season}.`;
    case "registration_made":
      return `${actor} registered ${child} for ${season} with ${org}.`;
    case "registration_withdrawn":
      return `${actor} withdrew ${child} from ${season} with ${org}.`;
    case "registration_placed":
      return `${org} placed ${child} in ${division} for ${season}.`;
    case "registration_moved":
      // 010: a child who was on a team leaves it with the move; the notice says so (FR-007).
      return `${org} moved ${child} to ${division} for ${season}.${
        n.params.fromTeamName ? ` ${child} is no longer on ${n.params.fromTeamName}.` : ""
      }`;
    case "registration_team_put_on":
      return `${org} put ${child} on ${n.params.teamName ?? "a team"} for ${season}.`;
    case "registration_team_moved":
      return `${org} moved ${child} from ${n.params.fromTeamName ?? "a team"} to ${n.params.teamName ?? "a team"} for ${season}.`;
    case "registration_team_taken_off":
      return `${org} took ${child} off ${n.params.teamName ?? "a team"} for ${season}.`;
    case "registration_removed":
      return `${org} removed ${possessive(child)} registration for ${season}.`;
    case "schedule_event_added":
    case "schedule_event_changed":
    case "schedule_event_cancelled":
    case "schedule_event_removed":
    case "staff_schedule_event_added":
    case "staff_schedule_event_changed":
    case "staff_schedule_event_cancelled":
    case "staff_schedule_event_removed":
      return scheduleNoticeSentence(n.kind, n.params);
    case "admin_chat_post_reported":
    case "chat_report_closed":
    case "staff_chat_report_closed":
    case "admin_chat_report_closed":
      return chatNoticeSentence(n.kind, {
        orgName: org,
        teamName: n.params.teamName ?? "a team",
      });
    case "admin_approved":
      return `${actor} approved ${n.params.leagueName ?? org}.`;
    case "admin_declined":
      return `${actor} declined ${n.params.leagueName ?? org}.${
        n.params.reason ? ` Reason: ${n.params.reason}` : ""
      }`;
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
  if (n.kind === "staff_removed") {
    return "If you think this is a mistake, ask an admin of the organization.";
  }
  return null;
}
