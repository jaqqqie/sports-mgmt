import type { RoleDefinition, TeamStaffEntry } from "@sm/contracts";
import type { ComponentRef, Ref } from "react";
import {
  Button,
  type ButtonProps,
  Card,
  EmptyState,
  Heading,
  Row,
  type RowProps,
  Text,
} from "@/ui";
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

/**
 * One card of the admin team page per team-scoped role (K1): the plural label as the heading, a row per person
 * ("Luis Ortega · Head coach", "Ashley Moore · Assistant · invite pending"), "No coach yet" when empty, then Add a
 * coach or the six-person limit. Rows open the coach sheet or the invite sheet only when `onOpen` is given (the
 * viewer can manage staff and the team is open: SI-14). The page owns what each control does.
 */
export function StaffCard({
  role,
  entries,
  maxPerTeam,
  canAdd,
  onAdd,
  onOpen,
  headingRef,
  addRef,
  rowRef,
}: {
  role: RoleDefinition;
  /** This role's entries on the team, in order. */
  entries: readonly TeamStaffEntry[];
  maxPerTeam: number;
  /** The viewer can add to this team (`Team.can.addStaff`) and the role isn't retired. */
  canAdd: boolean;
  onAdd: () => void;
  onOpen?: (entry: TeamStaffEntry) => void;
  headingRef: Ref<ComponentRef<typeof Heading>>;
  addRef: NonNullable<ButtonProps["ref"]>;
  rowRef: (entry: TeamStaffEntry) => NonNullable<RowProps["ref"]>;
}) {
  return (
    <Card testID="team-staff-card">
      <Heading ref={headingRef} level="heading" testID="team-staff-heading">
        {role.pluralLabel}
      </Heading>
      {entries.length === 0 ? (
        <EmptyState
          testID="team-staff-empty"
          title={TEAM_PAGE.noStaff(role.label)}
          {...(canAdd ? { body: `${TEAM_PAGE.addStaff(role.label)} to this team.` } : {})}
        />
      ) : (
        entries.map((e) => {
          const label = positionLabel(role, e.position);
          const name = e.kind === "member" ? `${e.firstName} ${e.lastName}` : e.inviteeName;
          const title = TEAM_PAGE.row(name, label);
          return (
            <Row
              key={entryId(e)}
              ref={rowRef(e)}
              testID="team-staff-row"
              chevron={false}
              title={title}
              {...(e.kind === "invite"
                ? {
                    status: { tone: "warning" as const, text: STAFF.invitePendingLabel },
                    accessibilityLabel: TEAM_PAGE.pendingRow(name, label),
                  }
                : {})}
              {...(onOpen ? { onPress: () => onOpen(e) } : {})}
            />
          );
        })
      )}
      {canAdd && entries.length < maxPerTeam ? (
        <Button
          ref={addRef}
          label={TEAM_PAGE.addStaff(role.label)}
          testID="team-staff-add"
          onPress={onAdd}
        />
      ) : null}
      {canAdd && entries.length >= maxPerTeam ? (
        <Text tone="muted" testID="team-staff-limit">
          {TEAM_PAGE.limit(maxPerTeam, role.pluralLabel)}
        </Text>
      ) : null}
    </Card>
  );
}
