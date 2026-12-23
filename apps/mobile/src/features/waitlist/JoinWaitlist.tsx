import type { LinkChild } from "@sm/contracts";
import { waitlistSharingWording } from "@sm/domain";
import { type ComponentRef, useRef } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { ActionError } from "@/features/common/errors";
import type { Division, OpenPage } from "@/features/registration/signUpAnswers";
import { Card, Heading, makeStyles, Text } from "@/ui";
import { JOIN } from "./wording";

const useStyles = makeStyles((t) => ({ step: { gap: t.space.lg } }));

/**
 * 050: in place of the details step for a full division: the place in line, what happens then, and what the club will see. The
 * buttons are the page's footer, after the words they agree to.
 */
export function JoinWaitlist({
  page,
  child,
  division,
  error,
  onRetry,
}: {
  page: OpenPage;
  child: LinkChild;
  division: Division;
  error: unknown;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);
  const org = page.orgName;
  const name = child.firstName;
  return (
    <View style={styles.step} testID="signup-join">
      <Heading ref={headingRef}>{JOIN.heading(division.name)}</Heading>
      <Card>
        <Heading level="heading">{JOIN.card}</Heading>
        <Text testID="waitlist-position">
          {JOIN.position(name, (division.places?.waiting ?? 0) + 1)}
        </Text>
        <Text>{JOIN.ifOpens(org)}</Text>
        <Text>{JOIN.chooses(org)}</Text>
        <Text tone="muted">{JOIN.nothingYet}</Text>
        <Text testID="waitlist-sharing">
          {waitlistSharingWording({ orgName: org, childFirstName: name })}
        </Text>
      </Card>
      <ActionError
        error={error}
        testID="waitlist-join-error"
        byCode={{ registration_closed: JOIN.closed }}
        onRetry={onRetry}
      />
    </View>
  );
}
