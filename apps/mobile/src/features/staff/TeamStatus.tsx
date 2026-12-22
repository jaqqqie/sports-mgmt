import type { RoleDefinition, Team, TeamStaffEntry } from "@sm/contracts";
import type { TeamNeed } from "@/features/teams/teamRules";
import { TEAM_SETTINGS } from "@/features/teams/wording";
import { type StatusFact, TeamStatusCard } from "./TeamStatusCard";
import { TEAM_PAGE } from "./wording";

const WORDS = TEAM_PAGE.status;

/**
 * What the team page's dark card says (040 A1, A7): an archived team's date and Restore, else the team's need with its button (Add a coach,
 * Open the invite) and how many players and events it has. Nothing when `need` is null: a season that is over, or staff this adult can't
 * read. Buttons show only to an adult who can manage staff, and Add only while there is room.
 */
export function TeamStatus({
  team,
  need,
  role,
  maxPerTeam,
  events,
  onAdd,
  onOpenInvite,
  restoring,
  onRestore,
}: {
  team: Team;
  need: TeamNeed | null;
  role: RoleDefinition | undefined;
  maxPerTeam: number;
  /** Events to come; undefined while loading or when this adult can't read the schedule. */
  events: number | undefined;
  onAdd: (roleKey: string) => void;
  onOpenInvite: (entry: TeamStaffEntry) => void;
  restoring: boolean;
  /** Absent: this adult can't restore it, or its season is archived too. */
  onRestore: (() => void) | undefined;
}) {
  if (team.archived) {
    return (
      <TeamStatusCard
        icon="archive"
        title={TEAM_SETTINGS.archivedOn(team.archived.at)}
        body={onRestore ? TEAM_SETTINGS.archivedNote : TEAM_SETTINGS.archivedReadOnly}
        action={
          onRestore
            ? {
                label: TEAM_SETTINGS.restore,
                testID: "team-restore",
                loading: restoring,
                onPress: onRestore,
              }
            : undefined
        }
      />
    );
  }
  if (!need || !role) return null;
  const staff = team.staff ?? [];
  const head = role.positions?.head ?? role.label;
  const room = staff.filter((e) => e.roleKey === role.key).length < maxPerTeam;
  const add =
    team.can.addStaff && room
      ? {
          label: TEAM_PAGE.addStaff(role.label),
          testID: "team-status-add",
          onPress: () => onAdd(role.key),
        }
      : undefined;
  const facts: StatusFact[] = [];
  if (team.playerCount !== null)
    facts.push({ text: WORDS.players(team.playerCount), done: team.playerCount > 0 });
  if (events !== undefined) facts.push({ text: WORDS.events(events), done: events > 0 });

  if (need.need === "nothing")
    return <TeamStatusCard icon="check" title={WORDS.nothing} facts={facts} />;
  if (need.need === "waiting") {
    const invite = staff.find((e) => e.kind === "invite" && e.inviteId === need.inviteId);
    return (
      <TeamStatusCard
        icon="changed"
        title={WORDS.waiting(need.name)}
        body={WORDS.waitingBody(head)}
        action={
          team.can.addStaff && invite
            ? {
                label: WORDS.openInvite,
                testID: "team-status-invite",
                onPress: () => onOpenInvite(invite),
              }
            : undefined
        }
        facts={facts}
      />
    );
  }
  const none = need.need === "staff";
  return (
    <TeamStatusCard
      icon="changed"
      title={none ? TEAM_PAGE.noStaff(role.label) : WORDS.noHead(head)}
      body={add ? (none ? WORDS.noStaffBody : WORDS.noHeadBody(head)) : undefined}
      action={add}
      facts={facts}
    />
  );
}
