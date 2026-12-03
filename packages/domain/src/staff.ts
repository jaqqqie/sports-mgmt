/**
 * Staff (006): limits, the season the Staff page uses, and the sentences about people on teams.
 * Pure and structurally typed (no dependency on the API contracts). Role and position words always
 * come from the role's own labels, never from a literal role key (research R13).
 */

export const STAFF_LIMITS = { maxPerTeam: 6, maxStaffAndInvites: 100 } as const;

export type StaffPositionKey = "head" | "assistant";

export type RoleWords = {
  key: string;
  label: string;
  pluralLabel: string;
  isAdmin?: boolean | undefined;
  positions: { head: string; assistant: string } | null;
  /**
   * From role data (007), never from a key: "org" = held for the whole organization, "team" = per team.
   * Typed `string` so plain role-data objects (whose literals widen) fit; only "org" is tested.
   */
  scope?: string | undefined;
};

function lower(s: string): string {
  return s.toLowerCase();
}

function listAnd(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** "a coach", "an assistant": the article follows the first letter. */
export function withArticle(word: string): string {
  return `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`;
}

/** Lower-case "head coach" / "assistant", or the role's own label when it has no positions. */
export function positionPhrase(role: RoleWords, position: StaffPositionKey | null): string {
  return lower(position !== null && role.positions ? role.positions[position] : role.label);
}

// --- FR-015: one season for the Staff page and the org page row ---

type SeasonDates = {
  startDate: string;
  endDate: string;
  archived?: unknown;
};

function byAsc<T>(f: (x: T) => string) {
  return (a: T, b: T): number => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0);
}

/**
 * In-dates season; else the soonest upcoming; else the most recently ended. Archived seasons never
 * count. ISO dates compare as text. `null` when there is none.
 */
export function pickStaffSeason<T extends SeasonDates>(
  seasons: readonly T[],
  today: string,
): T | null {
  const live = seasons.filter((s) => !s.archived);
  const current = live
    .filter((s) => s.startDate <= today && today <= s.endDate)
    .sort(byAsc((s) => s.startDate))
    .reverse();
  if (current[0]) return current[0];
  const upcoming = live.filter((s) => s.startDate > today).sort(byAsc((s) => s.startDate));
  if (upcoming[0]) return upcoming[0];
  const ended = live
    .filter((s) => s.endDate < today)
    .sort(byAsc((s) => s.endDate))
    .reverse();
  return ended[0] ?? null;
}

// --- Wording ---

export type StaffSummaryInput = {
  seasonId: string | null;
  roleKey: string | null;
  count: number;
  teamsWithout: number;
};

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** "Staff · 5 coaches, 3 teams without a coach" and its four other forms. */
export function staffRowText(summary: StaffSummaryInput, roles: readonly RoleWords[]): string {
  if (summary.seasonId === null) return "Staff · No seasons yet";
  const role = roles.find((r) => r.key === summary.roleKey);
  if (!role) return "Staff · No staff yet";
  if (summary.count === 0) return `Staff · No ${lower(role.pluralLabel)} yet`;
  const noun = summary.count === 1 ? lower(role.label) : lower(role.pluralLabel);
  const tail =
    summary.teamsWithout === 0
      ? "every team has one"
      : `${plural(summary.teamsWithout, "team")} without ${withArticle(lower(role.label))}`;
  return `Staff · ${summary.count} ${noun}, ${tail}`;
}

function roleOrder(roles: readonly RoleWords[], roleKey: string): number {
  const i = roles.findIndex((r) => r.key === roleKey);
  return i === -1 ? roles.length : i;
}

/** "Coach" · "Admin · Coach": the labels of the active memberships, in the roles' order. */
export function personRolesLine(
  memberships: readonly { roleKey: string }[],
  roles: readonly RoleWords[],
): string {
  return [...memberships]
    .sort((a, b) => roleOrder(roles, a.roleKey) - roleOrder(roles, b.roleKey))
    .map((m) => roles.find((r) => r.key === m.roleKey)?.label ?? m.roleKey)
    .join(" · ");
}

export type PersonTeamsInput = {
  memberships: readonly { roleKey: string }[];
  assignments: readonly {
    teamName: string;
    roleKey: string;
    position: StaffPositionKey | null;
  }[];
};

function capitalize(s: string): string {
  return s === "" ? s : `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
}

/**
 * "Head coach, 3rd–4th Gold and 5th Navy" · "Head coach, A · Assistant, B" · "Coach · no team this
 * season" · "Admin" (an admin with no team role).
 */
export function personTeamsLine(person: PersonTeamsInput, roles: readonly RoleWords[]): string {
  if (person.assignments.length > 0) {
    const groups: { label: string; teams: string[] }[] = [];
    for (const a of person.assignments) {
      const role = roles.find((r) => r.key === a.roleKey);
      const word =
        a.position !== null && role?.positions
          ? role.positions[a.position]
          : (role?.label ?? a.roleKey);
      const label = capitalize(word);
      const g = groups.find((x) => x.label === label);
      if (g) g.teams.push(a.teamName);
      else groups.push({ label, teams: [a.teamName] });
    }
    return groups.map((g) => `${g.label}, ${listAnd(g.teams)}`).join(" · ");
  }
  const teamRoles = person.memberships.filter(
    (m) => !roles.find((r) => r.key === m.roleKey)?.isAdmin,
  );
  if (teamRoles.length > 0) return `${personRolesLine(teamRoles, roles)} · no team this season`;
  return personRolesLine(person.memberships, roles);
}

/**
 * Active teams with no active member and no open invite in `roleKey` (SI-17), in the order given.
 * Teams whose staff is hidden (`null`) are skipped.
 */
export function teamsWithout<
  T extends { archived?: unknown; staff: readonly { roleKey: string }[] | null },
>(season: { divisions: readonly { teams: readonly T[] }[] }, roleKey: string): T[] {
  const out: T[] = [];
  for (const d of season.divisions) {
    for (const t of d.teams) {
      if (t.archived || t.staff === null) continue;
      if (!t.staff.some((s) => s.roleKey === roleKey)) out.push(t);
    }
  }
  return out;
}

export type MyTeamCaptionInput = {
  role: { label: string };
  position: { label: string } | null;
  others: readonly { name: string }[];
};

/** "Head coach · with Kendra Price" · "Assistant · with A and B" · "Head coach". */
export function myTeamCaption(row: MyTeamCaptionInput): string {
  const who = row.position?.label ?? row.role.label;
  return row.others.length === 0 ? who : `${who} · with ${listAnd(row.others.map((o) => o.name))}`;
}

// --- 007: office roles (org-wide, non-admin) ---

function heldInOrder(
  memberships: readonly { roleKey: string }[],
  roles: readonly RoleWords[],
): RoleWords[] {
  return roles.filter((r) => memberships.some((m) => m.roleKey === r.key));
}

/**
 * The subtitle of a person's row in an org-wide role's card: "Also a treasurer and a coach · also an
 * admin" (other non-admin roles first, then admin), "Also an admin", or the card's own label when
 * there is nothing else. Other roles come in the roles' order and read from their labels.
 */
export function officeRowText(
  person: { memberships: readonly { roleKey: string }[] },
  role: RoleWords,
  roles: readonly RoleWords[],
): string {
  const others = heldInOrder(person.memberships, roles).filter((r) => r.key !== role.key);
  const nonAdmin = others.filter((r) => !r.isAdmin).map((r) => withArticle(lower(r.label)));
  const hasAdmin = others.some((r) => r.isAdmin);
  const parts: string[] = [];
  if (nonAdmin.length > 0) parts.push(`Also ${listAnd(nonAdmin)}`);
  if (hasAdmin) parts.push(nonAdmin.length > 0 ? "also an admin" : "Also an admin");
  return parts.length > 0 ? parts.join(" · ") : role.label;
}

/** What a team-role row appends: "" or " · also registrar and treasurer" (the person's org-wide non-admin roles). */
export function teamRowSuffix(
  person: { memberships: readonly { roleKey: string }[] },
  roles: readonly RoleWords[],
): string {
  const office = heldInOrder(person.memberships, roles).filter(
    (r) => r.scope === "org" && !r.isAdmin,
  );
  return office.length === 0 ? "" : ` · also ${listAnd(office.map((r) => lower(r.label)))}`;
}

/** SI-20: what the confirmation names. */
export function removeFromStaffMessage(name: string, teams: readonly string[]): string {
  return teams.length === 0
    ? `${name} isn't on a team right now.`
    : `${name} comes off ${listAnd(teams)}.`;
}
