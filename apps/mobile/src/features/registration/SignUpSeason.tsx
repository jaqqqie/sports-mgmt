import type { LinkChild } from "@sm/contracts";
import { divisionSummary, formatDateRange, SPORT_LABELS } from "@sm/domain";
import type { ComponentRef, Ref } from "react";
import { View } from "react-native";
import { FeeNote, SignUpFeeCard } from "@/features/fees/SignUpFeeCard";
import { Button, Card, ChildMark, Heading, makeStyles, Row, Text } from "@/ui";
import type { OpenPage } from "./signUpAnswers";
import { SIGN_UP } from "./wording";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  // The button drops under the name when large text leaves the name too little room.
  child: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "center" as const,
    gap: t.space.md,
  },
  who: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: t.size.avatar * 2.5,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.md,
  },
  name: { flex: 1 },
}));

/** "Leo Ortega" (the child's own names; a preferred name is not the org's to see). */
export const fullName = (c: LinkChild): string => `${c.firstName} ${c.lastName}`;

/** Step 1 (037): the season, its fee, my children (each with Register, or already registered) and the divisions. */
export function SignUpSeason({
  page,
  slots,
  headingRef,
  registerRef,
  onRegister,
  onAddChild,
}: {
  page: OpenPage;
  slots: ReadonlyMap<string, number>;
  headingRef: Ref<ComponentRef<typeof Text>>;
  registerRef: (childId: string) => (node: unknown) => void;
  onRegister: (c: LinkChild) => void;
  onAddChild: () => void;
}) {
  const styles = useStyles();
  const { season } = page;
  return (
    <>
      <View style={styles.section}>
        <Heading ref={headingRef} testID="signup-season-heading">
          {season.name}
        </Heading>
        <Text variant="label" testID="signup-org">
          {page.orgName}
        </Text>
        <Text tone="muted" testID="signup-meta">
          {`${SPORT_LABELS[season.sport]} · ${formatDateRange(season.startDate, season.endDate)}`}
        </Text>
        <Text tone="muted" testID="signup-closes">
          {SIGN_UP.closes(page.closeDate)}
        </Text>
      </View>
      {page.fee === null ? (
        <FeeNote>
          <Text tone="muted" testID="signup-fees">
            {SIGN_UP.fees(page.orgName)}
          </Text>
        </FeeNote>
      ) : (
        <SignUpFeeCard fee={page.fee} orgName={page.orgName} />
      )}
      <View style={styles.section}>
        <Heading level="heading" testID="signup-children-heading">
          {SIGN_UP.children}
        </Heading>
        {page.children.length === 0 ? (
          <>
            <Text tone="muted" testID="signup-no-children">
              {SIGN_UP.noChildren}
            </Text>
            <Button large label={SIGN_UP.addChild} testID="signup-add-child" onPress={onAddChild} />
          </>
        ) : (
          page.children.map((c) => {
            const slot = slots.get(c.id);
            return (
              <Card key={c.id} testID="signup-child-row">
                <View style={styles.child}>
                  <View style={styles.who}>
                    {slot === undefined ? null : <ChildMark name={c.firstName} colorSlot={slot} />}
                    <View style={styles.name}>
                      <Text variant="label">{fullName(c)}</Text>
                      {c.registration ? (
                        <Text tone="muted" testID={`signup-registered-${c.id}`}>
                          {SIGN_UP.already(c.registration.divisionName)}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  {c.registration ? null : (
                    <Button
                      ref={registerRef(c.id)}
                      label={SIGN_UP.register}
                      accessibilityHint={fullName(c)}
                      testID={`signup-register-${c.id}`}
                      onPress={() => onRegister(c)}
                    />
                  )}
                </View>
              </Card>
            );
          })
        )}
      </View>
      <Card>
        <Heading level="heading">{SIGN_UP.divisions}</Heading>
        <Text tone="muted" testID="signup-asof">
          {SIGN_UP.asOf(season.ageAsOf)}
        </Text>
        {page.divisions.map((d) => (
          <Row
            key={d.id}
            testID="signup-division-row"
            title={d.name}
            subtitle={divisionSummary(d, season.ageAsOf)}
          />
        ))}
      </Card>
    </>
  );
}
