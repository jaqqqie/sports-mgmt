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
export type RoleFacts = { label: string; isAdmin: boolean };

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
  contactLabel: "Their email address",
  contactHint: "Only someone who signs in with this email address can accept the invite.",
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
  /** The top card (040): what the team still needs. */
  status: {
    noStaffBody: "Add someone from your staff, or invite someone new.",
    noHead: (head: string): string => `No ${lower(head)} yet`,
    noHeadBody: (head: string): string => `Choose ${a(head)} from the people here, or add one.`,
    waiting: (name: string): string => `Waiting for ${name}`,
    waitingBody: (head: string): string =>
      `Invited as ${lower(head)}. They join the team as soon as they accept.`,
    openInvite: "Open the invite",
    nothing: "Nothing to sort out",
    players: (n: number): string =>
      n === 0 ? "No players yet" : `${n} ${n === 1 ? "player" : "players"}`,
    events: (n: number): string =>
      n === 0 ? "No events to come" : `${n} ${n === 1 ? "event" : "events"} to come`,
  },
  /** The section that holds the schedule and chat rows: named for the ones that show. */
  links: (schedule: boolean, chat: boolean): string =>
    schedule && chat ? "Schedule and chat" : schedule ? "Schedule" : "Team chat",
  /** People on a team whose role this adult can't name. */
  staffWord: "staff",
  heading: (plural: string, n: number): string => (n === 0 ? plural : `${plural} · ${n}`),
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
  roleLine: (label: string, place: string, season: string): string =>
    `${label}: ${place} (${season})`,
  /** An org-wide role (007): "Registrar: <description>". */
  roleLineOrg: (label: string, description: string): string => `${label}: ${description}`,
  /** The Joined view (025 FR-010): the head place was taken, or the team was archived. `team` is the team's name from the lookup. */
  joinedAs: (team: string, assistantLabel: string): string =>
    `You’ve joined ${team} as ${withArticle(lower(assistantLabel))}`,
  joinedHeadTakenBody: (headLabel: string, assistantLabel: string): string =>
    `${headLabel} was already taken, so you joined as ${withArticle(lower(assistantLabel))}. Your admins have been told.`,
  joinedOrg: (org: string): string => `You’ve joined ${org}`,
  joinedNoTeamBody:
    "The team you were invited to was archived, so you’re on staff with no team for now. An admin can add you to a team.",
  continue: "Continue",
  /** The invite's role is already held (US1-7), from its label; the admin role keeps 002's "an admin". */
  alreadyHeld: (label: string): string =>
    `You’re already ${withArticle(lower(label))} of this organization`,
  alreadyOnTeam: (team: string): string => `You're already on ${team}`,
  alreadyOnTeamBody: "Nothing changed. You can find it under Teams.",
} as const;

/** The acceptance screen for a league role (008b FR-005, FR-006); the role's words come from its label, never a key. */
export const ACCEPT_LEAGUE = {
  sentence: (who: string, roleLabel: string, league: string): string =>
    `${who} invited you to be ${withArticle(lower(roleLabel))} of ${league}.`,
  alreadyTitle: "You’re already an admin of this league",
  alreadyBody: "Nothing changed. Open it with Admin on Home.",
} as const;

/** The words both accept screens use when the signed-in address is not the invited one, or the invite has no email (025). */
export const INVITE_ADDRESS = {
  wrongTitle: "This invite is for a different email address",
  wrongBody: (maskedEmail: string): string =>
    `It was sent to ${maskedEmail}. Sign in with that address to accept it, or ask the person who invited you to send a new invite to the address you use.`,
  switchAccount: "Sign out and use another email",
  close: "Close",
  noEmailTitle: "This invite can’t be used",
  noEmailBody:
    "It was made for a phone number. Invites now go to an email address. Ask the person who invited you to send a new one.",
} as const;

/** Invite step 2 for an org-scoped role (002's form, reached from step 1 or the Admins card). `role` null: 002's words. */
export const ORG_INVITE = {
  title: (role: Pick<RoleFacts, "label" | "isAdmin"> | null): string =>
    !role || role.isAdmin ? "Invite a co-admin" : INVITE_STEP2.title(role.label),
  /** After the link is made: when it works until, who can accept */
  sent: (name: string, until: string): string =>
    `${name} has been invited. The link works until ${until}. Only someone who signs in with that email address can accept it.`,
  /** The line under the form's title (025: nobody confirms). */
  intro: "Send the invite link yourself, from your own phone.",
} as const;
