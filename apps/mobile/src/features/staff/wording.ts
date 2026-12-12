/**
 * Every string the staff screens say (006 plan "Wording", binding). Single owner: screens import from here and never
 * inline or edit these. Role and position words always come from a `RoleDefinition` (label, pluralLabel, positions),
 * never from a role key (FR-003); examples use Coach. Counts and lines come from `@sm/domain` (re-exported below).
 */
import {
  myTeamCaption,
  officeRowText,
  personRolesLine,
  personTeamsLine,
  pickStaffSeason,
  positionPhrase,
  removeFromStaffMessage,
  STAFF_LIMITS,
  staffRowText,
  teamRowSuffix,
  teamsWithout,
  withArticle,
} from "@sm/domain";

export {
  myTeamCaption,
  officeRowText,
  personRolesLine,
  personTeamsLine,
  pickStaffSeason,
  positionPhrase,
  removeFromStaffMessage,
  STAFF_LIMITS,
  staffRowText,
  teamRowSuffix,
  teamsWithout,
  withArticle,
};

const lower = (s: string): string => s.toLowerCase();
/** "A" · "A and B" · "A, B and C". */
const joinAnd = (parts: readonly string[]): string =>
  parts.length <= 1
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
/** "a coach", "an assistant" from a role or position label. */
const a = (label: string): string => withArticle(lower(label));
/** "Luis Ortega" -> "Luis". */
export const firstNameOf = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

/**
 * "head coach of 3rd–4th White" · "an assistant on 3rd–4th White" · "a team manager on 3rd–4th White": the
 * contracts' phrase rule for a place on a team (`phrase` is `positionPhrase(role, position)`; a head reads "of").
 */
export const teamPlace = (
  phrase: string,
  position: "head" | "assistant" | null,
  team: string,
): string => (position === "head" ? `${phrase} of ${team}` : `${withArticle(phrase)} on ${team}`);

type RoleWords = { label: string; positions: { head: string; assistant: string } | null };

/**
 * The position's own label ("Head coach", "Assistant"), or the role's label when it has none or the position is null.
 * The one helper for every screen that shows a place on a team (it reads the role definition, never a key).
 */
export const positionLabel = (
  role: RoleWords | undefined,
  position: "head" | "assistant" | null,
): string =>
  position !== null && role?.positions ? role.positions[position] : (role?.label ?? "");

/** The role words step 2 and the 002 screens need: all from a role definition. */
export type RoleFacts = { label: string; isAdmin: boolean; needsMfa: boolean };

/** The Staff page. */
export const STAFF = {
  title: "Staff",
  invite: "Invite staff",
  byRole: "By role",
  byTeam: "By team",
  season: (name: string): string => `Season: ${name}`,
  alsoAdmin: "also an admin",
  invitePending: "invite pending",
  /** The status label on an invite row (the row's accessibility label keeps `invitePending`, which the flows match). */
  invitePendingLabel: "Invite pending",
  noTeam: (label: string): string => `${label} · no team this season`,
  gapsTitle: (label: string): string => `Teams without ${a(label)}`,
  gapsNone: (label: string): string => `Every team has ${a(label)}.`,
  noStaff: (label: string): string => `No ${lower(label)}`,
  noSeasons: "No seasons yet",
} as const;

/** Invite staff, step 1 (what will they do?). */
export const INVITE_STEP1 = {
  title: "What will they do?",
  next: "Next",
  cancel: "Cancel",
} as const;

/** Invite staff, step 2 (a team role). Contact fields are 002's. */
export const INVITE_STEP2 = {
  title: (label: string): string => `Invite ${a(label)}`,
  name: "Their name",
  season: "Season",
  team: "Team",
  as: "As",
  create: "Create invite link",
  /** `label` is the position's own label ("Head coach"). */
  headTaken: (name: string, label: string): string => `${name} is ${lower(label)}`,
  headInvited: (name: string, label: string): string => `${name} is invited as ${lower(label)}`,
  teamFull: (n: number, plural: string): string => `Full (${n} ${lower(plural)})`,
  teamGone: "That team was removed. Choose again.",
  retired: (label: string): string => `${label} is no longer offered.`,
  staffLimit: "An organization can have up to 100 staff and pending staff invites.",
  /** What step 2 says when a field is left out (the contact fields' messages are 002's). */
  needName: "Enter their name.",
  needTeam: "Choose a team.",
  needPosition: "Choose a position.",
  noTeams: "No teams in this season yet.",
  contactFor: "The invite is for their",
  contactLabel: (kind: "email" | "phone"): string =>
    kind === "email" ? "Their email" : "Their phone number",
  contactHint: "Only admins will see this, when they confirm who accepted.",
  /** The screen title when the role can't be found (a stale link). */
  unknownRoleTitle: "Invite staff",
  unknownRole: (what: string): string => `${what} is no longer offered.`,
  cancel: "Cancel",
} as const;

export const DISCARD_INVITE = {
  title: "Discard this invite?",
  message: "What you entered hasn't been saved.",
} as const;

/** Lines shown once after a write (announced and posted to the page that stays). */
export const NOTICE = {
  invited: (name: string): string => `Invited ${name}.`,
  added: (name: string, phrase: string): string => `Added ${name} as ${phrase}.`,
  madeHead: (name: string, phrase: string): string => `${name} is now ${phrase}.`,
  removedFromTeam: (name: string): string => `Removed ${name} from this team.`,
  removedFromStaff: (name: string): string => `Removed ${name} from staff.`,
} as const;

/** The admin team page. */
export const TEAM_PAGE = {
  addStaff: (label: string): string => `Add ${a(label)}`,
  inviteNew: (label: string): string => `Invite ${withArticle(`new ${lower(label)}`)}`,
  noStaff: (label: string): string => `No ${lower(label)} yet`,
  limit: (n: number, plural: string): string =>
    `A team can have up to ${n} ${lower(plural)}, pending invites included.`,
  edit: "Edit team",
  row: (name: string, position: string): string => `${name} · ${position}`,
  pendingRow: (name: string, position: string): string => `${name} · ${position} · invite pending`,
} as const;

/** The add-staff picker. */
export const PICKER = {
  title: (label: string): string => `Add ${a(label)}`,
  already: "Already on this team",
  as: "As",
  add: "Add",
  gone: (name: string): string => `${name} is no longer on staff.`,
} as const;

/** The coach-on-team sheet. `head`/`assistant` are the role's own position labels. */
export const SHEET = {
  title: (name: string, team: string): string => `${name}, ${team}`,
  makeHead: (head: string): string => `Make ${lower(head)}`,
  makeAssistant: (assistant: string): string => `Make ${lower(assistant)}`,
  remove: "Remove from this team",
  seeAll: (first: string): string => `See all of ${first}'s teams`,
  close: "Close",
  /** The head's name; `name` the person being promoted; the head's first name opens the second clause. */
  swapTitle: (
    headName: string,
    name: string,
    positions: { head: string; assistant: string },
  ): string =>
    `${headName} is ${lower(positions.head)}. Make ${name} ${lower(positions.head)} and ${firstNameOf(headName)} ${a(positions.assistant)}?`,
  swapConfirm: (head: string): string => `Make ${lower(head)}`,
  removeTitle: (name: string, team: string): string => `Remove ${name} from ${team}?`,
  removeMessage: (name: string): string => `${name} stays on staff.`,
  removeConfirm: "Remove",
} as const;

/** The staff member page. */
export const MEMBER = {
  /** Said when the person is not on staff and we never learned their name (a stale link). */
  notOnStaff: "That person is no longer on staff.",
  remove: "Remove from staff",
  removeTitle: (name: string): string => `Remove ${name} from staff?`,
  removeConfirm: "Remove",
  /** 007 "Remove as <role>" on a role card. */
  removeAs: (label: string): string => `Remove as ${lower(label)}`,
  removeAsTitle: (name: string, label: string): string => `Remove ${name} as ${lower(label)}?`,
  /** `teams` are the teams this role holds; `staying` the labels of the other non-admin roles, in the roles' order. */
  removeAsMessage: (name: string, teams: readonly string[], staying: readonly string[]): string => {
    const stays = `stays ${joinAnd(staying.map(a))}`;
    return teams.length === 0
      ? `${name} ${stays}.`
      : `${name} comes off ${joinAnd(teams)} and ${stays}.`;
  },
  removeAsConfirm: "Remove",
  removedAs: (name: string, label: string): string => `Removed ${name} as ${lower(label)}.`,
  noLongerRole: (name: string, label: string): string => `${name} is no longer ${a(label)}.`,
  /** Remove from staff over several roles: the teams first, then the org-wide roles (one role: `removeFromStaffMessage`). */
  removeAllMessage: (
    name: string,
    teams: readonly string[],
    orgRoles: readonly string[],
  ): string => {
    const stops = orgRoles.length > 0 ? `stops being ${joinAnd(orgRoles.map(a))}` : "";
    if (teams.length === 0) return `${name} ${stops}.`;
    const off = `comes off ${joinAnd(teams)}`;
    return `${name} ${off}${stops ? ` and ${stops}` : ""}.`;
  },
  secondStepSet: "Second sign-in step set up",
  secondStepNotSet: "Second sign-in step not set up yet",
  reset: "Reset second sign-in step",
} as const;

/** The OK-only dialog when deleting a team that still has staff (`plural` is the role's plural label). */
export const DELETE_REFUSED = {
  title: (team: string, plural: string): string => `${team} still has ${lower(plural)}`,
  message: (team: string, plural: string): string =>
    `Remove ${team}'s ${lower(plural)} first, or archive it.`,
  ok: "OK",
} as const;

/** What the API's staff refusals say on a form (contracts/api.md "Errors"). */
export const STAFF_ERRORS = {
  teamStaffLimit: "A team can have up to 6 people in this role, pending invites included.",
  staffLimit: "An organization can have up to 100 staff and pending staff invites.",
  positionTaken: "Someone already holds that position.",
  roleRetired: "That role is no longer offered.",
  alreadyOnTeam: "They are already on this team.",
} as const;

/** The invite acceptance screen (changed). `place` is `teamPlace(...)`. */
export const ACCEPT = {
  /** The header of the acceptance screen: an admin invite keeps 002's words; any other role is just an invitation. */
  title: (role: Pick<RoleFacts, "isAdmin"> | null): string =>
    role?.isAdmin ? "Admin invitation" : "Invitation",
  waitingTitle: "Waiting for an admin to confirm",
  /** After Accept, while an admin confirms: what the person is not yet, and whether a second step follows. */
  waitingBody: (role: RoleFacts | null): string => {
    const notYet = !role || role.isAdmin ? "an admin" : withArticle(lower(role.label));
    const second =
      !role || role.needsMfa ? ", and then you’ll set up your second sign-in step." : ".";
    return `You’re not ${notYet} yet. You’ll get a notice in Activity once an admin of the organization confirms it’s you${second}`;
  },
  roleLine: (label: string, place: string, season: string): string =>
    `${label}: ${place} (${season})`,
  /** An org-wide role (007): "Registrar: <description>". */
  roleLineOrg: (label: string, description: string): string => `${label}: ${description}`,
  noSecondStep: "No second sign-in step is needed.",
  /** An org-wide role that needs the step (007): an admin confirms first, then the person sets it up on this phone. */
  orgWideSecondStep:
    "This role needs a second sign-in step. After an admin confirms you, you'll set it up on this phone.",
  /** The invite's role is already held (US1-7), from its label; the admin role keeps 002's "an admin". */
  alreadyHeld: (label: string): string =>
    `You’re already ${withArticle(lower(label))} of this organization`,
  alreadyOnTeam: (team: string): string => `You're already on ${team}`,
  alreadyOnTeamBody: "Nothing changed. You can find it under Manage.",
} as const;

/** The acceptance screen for a league role (008b FR-005, FR-006); the role's words come from its label, never a key. */
export const ACCEPT_LEAGUE = {
  sentence: (who: string, roleLabel: string, league: string): string =>
    `${who} invited you to be ${withArticle(lower(roleLabel))} of ${league}.`,
  /** An operator invite has no confirmation, so this is not 007's line (spec "Changed after approval"). */
  secondStep:
    "This role needs a second sign-in step. You set it up next, with Face ID or an authenticator app, before you see anything.",
  alreadyTitle: "You’re already an admin of this league",
  alreadyBody: "Nothing changed. You can find it under Manage.",
} as const;

/** The admin confirm screen (changed). `role` is the invite's role definition, or null while roles load (002's words). */
export const CONFIRM = {
  title: (role: Pick<RoleFacts, "label" | "isAdmin"> | null): string =>
    !role || role.isAdmin ? "Confirm admin" : `Confirm ${lower(role.label)}`,
  heading: (role: Pick<RoleFacts, "label" | "isAdmin"> | null): string =>
    !role || role.isAdmin ? "Confirm new admin" : `Confirm new ${lower(role.label)}`,
  /** The line under the sentence: what happens once the admin confirms. */
  consequence: (org: string, role: RoleFacts | null): string =>
    !role || role.isAdmin
      ? `They become an admin of ${org} once you do${!role || role.needsMfa ? ", and set up their own second sign-in step" : ""}.`
      : `They join ${org} once you do${role.needsMfa ? ", and set up their own second sign-in step" : ""}.`,
  willJoin: (name: string, place: string, season: string): string =>
    `${name} will join as ${place} (${season}).`,
  noTeam: (team: string, name: string): string =>
    `${team} was archived. ${name} will join with no team.`,
  headTaken: (head: string, team: string, positionLabel: string): string =>
    `${head} is now ${lower(positionLabel)} of ${team}.`,
  asAssistant: (assistantLabel: string): string => `Confirm as ${lower(assistantLabel)}`,
  alreadyOnTeam: (name: string, team: string): string => `${name} is already on ${team}.`,
} as const;

/** Invite step 2 for an org-scoped role (002's form, reached from step 1 or the Admins card). `role` null: 002's words. */
export const ORG_INVITE = {
  title: (role: Pick<RoleFacts, "label" | "isAdmin"> | null): string =>
    !role || role.isAdmin ? "Invite a co-admin" : INVITE_STEP2.title(role.label),
  /** After the link is made: when it works until, and whether a second step follows an admin's confirmation. */
  sent: (name: string, until: string, role: RoleFacts | null): string =>
    `${name} has been invited. The link works until ${until}. ${
      !role || role.needsMfa
        ? "They’ll set up a second sign-in step after an admin confirms who they are."
        : ACCEPT.noSecondStep
    }`,
} as const;
