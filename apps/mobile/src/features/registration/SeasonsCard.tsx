import type { ChildDetail, ChildRegistration } from "@sm/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, createRef, type RefObject, useRef, useState } from "react";
import { View } from "react-native";
import { focusNode } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { NextBox, useChildSchedules } from "@/features/schedules/NextBox";
import { Button, Card, Heading, makeStyles, Text } from "@/ui";
import { WithdrawDialog } from "./WithdrawDialog";
import { SEASONS } from "./wording";

const useStyles = makeStyles((t) => ({ row: { gap: t.space.xs }, rows: { gap: t.space.md } }));

/** The Next box of a row, from the child's schedules answer by `registrationId` (no item, no box). */
function NextBoxFor({
  childId,
  registrationId,
  schedules,
}: {
  childId: string;
  registrationId: string;
  schedules: ReturnType<typeof useChildSchedules>;
}) {
  const item = schedules?.items.find((x) => x.registrationId === registrationId);
  return item ? <NextBox childId={childId} item={item} /> : null;
}

type ButtonRef = RefObject<ComponentRef<typeof Button> | null>;

/**
 * The Seasons card on the child page (G2; FR-016): each active registration, newest season first: season and org, the division
 * or "Needs a division", who registered and when, the team and its coaches by name (010) or "Team not assigned yet", and Withdraw until the season's start date (the API's
 * `can.withdraw`), then "To withdraw, ask <org>.". Withdraw asks first (focus: the question); Cancel returns focus to the button,
 * and a withdrawal refetches and focuses the card's heading (the page's heading when no card is left). 011: a row with a team also holds its Next box.
 */
export function SeasonsCard({
  child,
  items,
  fallbackRef,
}: {
  child: ChildDetail;
  items: readonly ChildRegistration[];
  /** Focus lands here when the last registration has gone and with it the card. */
  fallbackRef: RefObject<unknown>;
}) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const buttons = useRef(new Map<string, ButtonRef>());
  const [asking, setAsking] = useState<ChildRegistration | null>(null);
  const schedules = useChildSchedules(child.id);
  const buttonRef = (id: string): ButtonRef => {
    let ref = buttons.current.get(id);
    if (!ref) {
      ref = createRef();
      buttons.current.set(id, ref);
    }
    return ref;
  };
  if (items.length === 0 && asking === null) return null;
  const name = child.firstName;
  return (
    <Card testID="child-seasons-card">
      <Heading ref={headingRef} level="heading" testID="child-seasons-heading">
        {SEASONS.title}
      </Heading>
      <View style={styles.rows}>
        {items.map((i) => (
          <View key={i.id} testID="child-season-row" style={styles.row}>
            <Text variant="label">{SEASONS.seasonLine(i.seasonName, i.orgName)}</Text>
            <Text testID="child-season-division">{i.division?.name ?? SEASONS.needsDivision}</Text>
            <Text tone="muted" testID="child-season-by">
              {SEASONS.by(i.registeredBy.name, i.registeredBy.isMe, i.registeredAt)}
            </Text>
            <Text tone="muted" testID="child-season-team">
              {i.team ? SEASONS.team(i.team.name) : SEASONS.noTeam}
            </Text>
            {(i.team?.staffGroups ?? [])
              .filter((g) => g.people.length > 0)
              .map((g) => (
                <Text key={g.label} tone="muted" testID="child-season-staff">
                  {SEASONS.staff(g)}
                </Text>
              ))}
            {i.team ? (
              <NextBoxFor childId={child.id} registrationId={i.id} schedules={schedules} />
            ) : null}
            {i.can.withdraw ? (
              <Button
                ref={buttonRef(i.id)}
                variant="secondary"
                label={SEASONS.withdraw}
                accessibilityHint={SEASONS.confirm.title(name, i.seasonName)}
                testID="child-season-withdraw"
                onPress={() => setAsking(i)}
              />
            ) : (
              <Text testID="child-season-ask">{SEASONS.ask(i.orgName)}</Text>
            )}
          </View>
        ))}
      </View>
      <WithdrawDialog
        childId={child.id}
        childName={name}
        item={asking}
        onCancel={() => {
          const id = asking?.id;
          setAsking(null);
          if (id) focusNode(buttons.current.get(id)?.current);
        }}
        onDone={async () => {
          setAsking(null);
          await queryClient.invalidateQueries({ queryKey: queryKeys.childRegistrations(child.id) });
          await queryClient.invalidateQueries({ queryKey: queryKeys.childActivity(child.id) });
          const left =
            queryClient.getQueryData<{ items: unknown[] }>(queryKeys.childRegistrations(child.id))
              ?.items.length ?? 0;
          focusNode(left > 0 ? headingRef.current : fallbackRef.current);
        }}
        onChanged={() =>
          void queryClient.invalidateQueries({ queryKey: queryKeys.childRegistrations(child.id) })
        }
      />
    </Card>
  );
}
