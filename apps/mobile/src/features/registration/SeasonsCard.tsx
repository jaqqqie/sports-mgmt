import type { ChildDetail, ChildRegistration } from "@sm/contracts";
import { useQueryClient } from "@tanstack/react-query";
import {
  type ComponentRef,
  createRef,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from "react";
import { View } from "react-native";
import { focusNode } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { FIND } from "@/features/clubs/wording";
import { LoadError } from "@/features/common/errors";
import { ChildFeeLine, ChildFeeStatus } from "@/features/fees/ChildFeeLine";
import { where } from "@/features/schedules/routes";
import { NEXT_BOX } from "@/features/schedules/wording";
import { ChildWaitlist } from "@/features/waitlist/ChildWaitlist";
import { SIGNED } from "@/features/waivers/wording";
import { Button, Card, Heading, makeStyles, Placeholder, StatusLabel, Text } from "@/ui";
import type { useChildRegistrations } from "./useRegistrationQueries";
import { WithdrawDialog } from "./WithdrawDialog";
import { SEASONS } from "./wording";

const useStyles = makeStyles((t) => ({
  row: { gap: t.space.xs },
  rows: { gap: t.space.md },
  season: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
  },
}));

type ButtonRef = RefObject<ComponentRef<typeof Button> | null>;

/**
 * Teams & seasons on the child page (009 FR-016, 010, 018 FR-006/007): each active registration, newest season first, led by the
 * team's name (or "Team not assigned yet"), then season and org with a "Registered" label, the division or "Needs a division", the
 * coaches by name, who registered and when, See schedule when there is a team, and Withdraw until the season's start date (the API's
 * `can.withdraw`), then "To withdraw, ask <org>.". Then `after` (the open sign-ups naming this child, 018 FR-007). With neither:
 * 050: the child's waitlist entries follow the registrations (`openSignUp` finishes an offered one).
 * "Not signed up for a season yet.". Withdraw asks first (focus: the question); Cancel returns focus to the button, and a withdrawal
 * refetches and focuses the card's heading.
 */
export function SeasonsCard({
  child,
  registrations,
  after,
  afterCount,
  teamIdFor,
  openSchedule,
  openPay,
  openWaivers,
  openSignUp,
  onFind,
}: {
  child: ChildDetail;
  registrations: ReturnType<typeof useChildRegistrations>;
  /** Rows after the registrations (the open sign-ups), and how many there are. */
  after?: ReactNode;
  afterCount: number;
  /**
   * The team id of a registration, from the child's schedules read (`registrationId`): registrations carry the team's name only.
   * Undefined (no item, or the read failed): no See schedule link, as 011's Next box.
   */
  teamIdFor: (registrationId: string) => string | undefined;
  /** Opens a team's schedule, remembering the link that opened it (the page returns focus to it on Back). */
  openSchedule: (opener: RefObject<unknown>, href: ReturnType<typeof where.schedule>) => void;
  /**
   * 013: opens the pay step for a registration, remembering `opener` (focus returns to it on Back: the row's Pay button, or its fee
   * line once the Pay button is gone because the fee is paid).
   */
  openPay: (opener: RefObject<unknown>, registrationId: string) => void;
  /** 049: the signed papers of a sign-up. */
  openWaivers: (opener: RefObject<unknown>, registrationId: string) => void;
  /** 050: the sign-up page of an offered place. */
  openSignUp: (opener: RefObject<unknown>, code: string) => void;
  /** 046 A7: with no sign-ups and none offered, "Find a club or league". Absent while the offers are still being read. */
  onFind?: ((opener: RefObject<unknown>) => void) | undefined;
}) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const buttons = useRef(new Map<string, ButtonRef>());
  const feeLines = useRef(new Map<string, RefObject<ComponentRef<typeof View> | null>>());
  const feeRef = (key: string): RefObject<ComponentRef<typeof View> | null> => {
    let ref = feeLines.current.get(key);
    if (!ref) {
      ref = createRef();
      feeLines.current.set(key, ref);
    }
    return ref;
  };
  const [asking, setAsking] = useState<ChildRegistration | null>(null);
  const buttonRef = (key: string): ButtonRef => {
    let ref = buttons.current.get(key);
    if (!ref) {
      ref = createRef();
      buttons.current.set(key, ref);
    }
    return ref;
  };
  // A 404 (no longer my child) is the query client's to handle: no card.
  if (registrations.isError && isApiError(registrations.error, "not_found")) return null;
  const items = registrations.data?.items ?? [];
  const waiting = registrations.data?.waitlist ?? [];
  const name = child.firstName;
  return (
    <Card testID="child-seasons-card">
      <Heading ref={headingRef} level="heading" testID="child-seasons-heading">
        {SEASONS.title}
      </Heading>
      {registrations.isError ? (
        <LoadError error={registrations.error} onRetry={() => void registrations.refetch()} />
      ) : null}
      {registrations.isPending && registrations.fetchStatus !== "idle" ? (
        <Placeholder rows={1} />
      ) : null}
      <View style={styles.rows}>
        {items.map((i) => (
          <View key={i.id} testID="child-season-row" style={styles.row}>
            <Text variant="label" testID="child-season-team">
              {i.team ? i.team.name : SEASONS.noTeam}
            </Text>
            <View style={styles.season}>
              <Text>{SEASONS.seasonLine(i.seasonName, i.orgName)}</Text>
              <StatusLabel tone="positive" text={SEASONS.registered} />
              {i.fee ? <ChildFeeStatus registrationId={i.id} fee={i.fee} /> : null}
            </View>
            {i.fee ? (
              <ChildFeeLine
                registrationId={i.id}
                fee={i.fee}
                orgName={i.orgName}
                feeRef={feeRef(i.id)}
                payRef={buttonRef(`pay-${i.id}`)}
                onPay={() =>
                  openPay(
                    {
                      // The Pay button; once it is gone (paid), the fee line takes the focus.
                      get current() {
                        return buttonRef(`pay-${i.id}`).current ?? feeRef(i.id).current;
                      },
                    },
                    i.id,
                  )
                }
              />
            ) : null}
            <Text testID="child-season-division">{i.division?.name ?? SEASONS.needsDivision}</Text>
            {(i.team?.staffGroups ?? [])
              .filter((g) => g.people.length > 0)
              .map((g) => (
                <Text key={g.label} tone="muted" testID="child-season-staff">
                  {SEASONS.staff(g)}
                </Text>
              ))}
            <Text tone="muted" testID="child-season-by">
              {SEASONS.by(i.registeredBy.name, i.registeredBy.isMe, i.registeredAt)}
            </Text>
            {i.team && teamIdFor(i.id) ? (
              <Button
                ref={buttonRef(`schedule-${i.id}`)}
                variant="secondary"
                label={NEXT_BOX.seeSchedule}
                accessibilityLabel={SEASONS.seeScheduleSpoken(i.team.name)}
                testID="next-see-schedule"
                onPress={() => {
                  const teamId = teamIdFor(i.id);
                  if (!teamId) return;
                  openSchedule(
                    buttonRef(`schedule-${i.id}`),
                    where.schedule({ kind: "guardian", childId: child.id, teamId }),
                  );
                }}
              />
            ) : null}
            <Button
              ref={buttonRef(`waivers-${i.id}`)}
              variant="secondary"
              label={SIGNED.row}
              accessibilityLabel={`${SIGNED.row}, ${i.seasonName}`}
              testID="child-season-waivers"
              onPress={() => openWaivers(buttonRef(`waivers-${i.id}`), i.id)}
            />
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
        {(registrations.data?.endedSigned ?? []).map((e) => (
          // 049: the sign-up is over; what was signed stays with the family.
          <View key={e.registrationId} testID="child-ended-signed" style={styles.row}>
            <Text>{SEASONS.seasonLine(e.seasonName, e.orgName)}</Text>
            <Button
              ref={buttonRef(`waivers-${e.registrationId}`)}
              variant="secondary"
              label={SIGNED.row}
              accessibilityLabel={`${SIGNED.row}, ${e.seasonName}`}
              testID="child-ended-waivers"
              onPress={() =>
                openWaivers(buttonRef(`waivers-${e.registrationId}`), e.registrationId)
              }
            />
          </View>
        ))}
        <ChildWaitlist
          childId={child.id}
          childName={name}
          entries={waiting}
          onFinish={openSignUp}
          onGone={() => focusNode(headingRef.current)}
        />
        {after}
        {registrations.isSuccess &&
        items.length === 0 &&
        waiting.length === 0 &&
        afterCount === 0 ? (
          <>
            <Text tone="muted" testID="child-seasons-none">
              {SEASONS.none}
            </Text>
            {onFind ? (
              <Button
                ref={buttonRef("find")}
                variant="secondary"
                label={FIND.title}
                testID="child-seasons-find"
                onPress={() => onFind(buttonRef("find"))}
              />
            ) : null}
          </>
        ) : null}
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
          // 018: a season still open for sign-up comes back as a Sign up row.
          await queryClient.invalidateQueries({ queryKey: queryKeys.needsYou });
          focusNode(headingRef.current);
        }}
        onChanged={() =>
          void queryClient.invalidateQueries({ queryKey: queryKeys.childRegistrations(child.id) })
        }
      />
    </Card>
  );
}
