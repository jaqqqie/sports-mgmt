import type { CoachRoster } from "@sm/contracts";
import type { ComponentRef, RefObject } from "react";
import { View } from "react-native";
import { Card, EmptyState, Heading, makeStyles, StackedText } from "@/ui";
import { COACH_ROSTER, fullName, gradeAge } from "./wording";

const useStyles = makeStyles((t) => ({ row: { paddingVertical: t.space.xs } }));

/**
 * The coach's Roster card (US3-1, FR-010, FR-012): "Roster · N", then each player's name and "Grade 3 · Age 8" in the order the API
 * sends them (last name, first name). Rows are plain text and open nothing. Only those four fields are read from a row, whatever
 * else the answer holds: never a birth date, "Outside range", the registration date, a guardian, or who has no team.
 * `roster: null` (no `own_team_rosters.read` on this team) shows no card at all.
 */
export function CoachRosterCard({
  roster,
  orgName,
  headingRef,
}: {
  roster: CoachRoster | null;
  orgName: string;
  /** The card's heading, for a page opened at this card (020 FR-007). */
  headingRef?: RefObject<unknown>;
}) {
  const styles = useStyles();
  if (!roster) return null;
  // Two players may share a name, grade and age: the nth of a kind gets "#n", so keys never repeat (rows never reorder while shown).
  const seen = new Map<string, number>();
  const keys = new Map<object, string>();
  for (const p of roster.players) {
    const base = `${p.lastName}|${p.firstName}|${p.grade}|${p.ageOnAsOf}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    keys.set(p, `${base}#${n}`);
  }
  return (
    <Card testID="coach-roster-card">
      <Heading
        ref={headingRef as RefObject<ComponentRef<typeof Heading>> | undefined}
        level="heading"
        testID="coach-roster-heading"
      >
        {COACH_ROSTER.heading(roster.players.length)}
      </Heading>
      {roster.players.length === 0 ? (
        <EmptyState testID="coach-roster-empty" title={COACH_ROSTER.empty(orgName)} />
      ) : (
        roster.players.map((p) => {
          const name = fullName(p);
          const second = gradeAge(p);
          return (
            <View
              key={keys.get(p)}
              accessible
              accessibilityLabel={`${name}, ${second}`}
              testID="coach-roster-row"
              style={styles.row}
            >
              <StackedText title={name} subtitle={second} />
            </View>
          );
        })
      )}
    </Card>
  );
}
