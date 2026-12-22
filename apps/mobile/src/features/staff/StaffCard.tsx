import type { RoleDefinition, TeamStaffEntry } from "@sm/contracts";
import type { ComponentRef, Ref } from "react";
import { Avatar, type Heading, ListCard, ListRow, ListSection, type Tappable, Text } from "@/ui";
import { positionLabel, STAFF, TEAM_PAGE } from "./wording";

const byName = (a: { firstName: string; lastName: string }, b: typeof a): number =>
  `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, undefined, {
    sensitivity: "base",
  });

/** The head first, then the others by name, then pending invites (as the API sends them): FR-016. */
export function orderStaff(entries: readonly TeamStaffEntry[]): TeamStaffEntry[] {
  const members = entries.filter((e) => e.kind === "member");
  const invites = entries.filter((e) => e.kind === "invite");
  members.sort(
    (a, b) => Number(b.position === "head") - Number(a.position === "head") || byName(a, b),
  );
  return [...members, ...invites];
}

export const entryId = (e: TeamStaffEntry): string =>
  e.kind === "member" ? e.assignmentId : e.inviteId;

/** "Ray Dawson" -> "RD". */
const initialsOf = (name: string): string => {
  const words = name.trim().split(/\s+/);
  const last = words.length > 1 ? (words.at(-1) ?? "") : "";
  return `${words[0]?.slice(0, 1) ?? ""}${last.slice(0, 1)}`;
};

/**
 * One section of the admin team page per team-scoped role (K1; the look of 040): the plural label and count as the heading, Add a coach
 * beside it, a row per person (name, then "Head coach"; an invite says "Invite pending"), "No coach yet" when empty, and the six-person
 * limit. Rows open the coach sheet or the invite sheet only when `onOpen` is given (the viewer can manage staff and the team is open:
 * SI-14). The page owns what each control does.
 */
export function StaffCard({
  role,
  entries,
  maxPerTeam,
  canAdd,
  needed,
  onAdd,
  onOpen,
  headingRef,
  rowRef,
}: {
  role: RoleDefinition;
  /** This role's entries on the team, in order. */
  entries: readonly TeamStaffEntry[];
  maxPerTeam: number;
  /** The viewer can add to this team (`Team.can.addStaff`) and the role isn't retired. */
  canAdd: boolean;
  /** The top card says the team still needs one: the empty row is marked too. */
  needed: boolean;
  onAdd: () => void;
  onOpen?: (entry: TeamStaffEntry) => void;
  headingRef: Ref<ComponentRef<typeof Heading>>;
  rowRef: (entry: TeamStaffEntry) => (node: ComponentRef<typeof Tappable> | null) => void;
}) {
  const room = entries.length < maxPerTeam;
  return (
    <ListSection
      testID="team-staff-card"
      title={TEAM_PAGE.heading(role.pluralLabel, entries.length)}
      headingRef={headingRef}
      headingTestID="team-staff-heading"
      action={
        canAdd && room
          ? { label: TEAM_PAGE.addStaff(role.label), testID: "team-staff-add", onPress: onAdd }
          : undefined
      }
    >
      <ListCard>
        {entries.length === 0 ? (
          <ListRow
            testID="team-staff-empty"
            title={TEAM_PAGE.noStaff(role.label)}
            {...(needed ? { icon: "changed" as const } : null)}
          />
        ) : null}
        {entries.map((e) => {
          const label = positionLabel(role, e.position);
          const name = e.kind === "member" ? `${e.firstName} ${e.lastName}` : e.inviteeName;
          const pending = e.kind === "invite";
          return (
            <ListRow
              key={entryId(e)}
              ref={rowRef(e)}
              testID="team-staff-row"
              leading={
                <Avatar
                  small={pending ? "quiet" : "ink"}
                  label={name}
                  initials={initialsOf(name)}
                />
              }
              title={name}
              details={[label]}
              warning={pending ? STAFF.invitePendingLabel : null}
              accessibilityLabel={
                pending ? TEAM_PAGE.pendingRow(name, label) : TEAM_PAGE.row(name, label)
              }
              onPress={onOpen ? () => onOpen(e) : undefined}
            />
          );
        })}
      </ListCard>
      {canAdd && !room ? (
        <Text variant="caption" tone="muted" testID="team-staff-limit">
          {TEAM_PAGE.limit(maxPerTeam, role.pluralLabel)}
        </Text>
      ) : null}
    </ListSection>
  );
}
