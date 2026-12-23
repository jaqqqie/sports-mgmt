import type { LinkChild } from "@sm/contracts";
import { type SignupItem, sharingWordingV3 } from "@sm/domain";
import { type ComponentRef, type ReactNode, useRef } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { AlertText, describeError } from "@/features/common/errors";
import { FeeNote } from "@/features/fees/SignUpFeeCard";
import { SIGN_UP_FEE } from "@/features/fees/wording";
import { JOIN } from "@/features/waitlist/wording";
import { Banner, Card, ChildMark, Heading, Icon, makeStyles, Tappable, Text } from "@/ui";
import { fullName } from "./SignUpSeason";
import { type Answers, type OpenPage, pickedFor } from "./signUpAnswers";
import { FORM, gradeLine, SIGN_UP, STEPS } from "./wording";

const useStyles = makeStyles((t) => ({
  step: { gap: t.space.lg },
  // "Change" drops under the name when large text leaves the name too little room.
  summary: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "center" as const,
    gap: t.space.md,
    padding: t.space.lg,
    borderRadius: t.radius.card,
    backgroundColor: t.color.surface,
  },
  who: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: t.size.avatar * 3,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.md,
  },
  words: { flex: 1 },
  line: { flexDirection: "row" as const, gap: t.space.sm },
}));

/** The check, the last step (037, H-2): the child and answers with Change, exactly what the org will see (version 3), and the fee. The button follows it. */
export function SignUpCheck({
  page,
  child,
  slot,
  answers,
  items,
  busy,
  error,
  notice,
  onChangeAnswers,
  onRetry,
}: {
  page: OpenPage;
  child: LinkChild;
  slot: number | undefined;
  answers: Answers;
  /** What this sign-up's details list as shared (047). */
  items: readonly SignupItem[];
  busy: boolean;
  error: unknown;
  /** 049: the club stopped asking for papers while the parent was here. */
  notice?: string | null;
  onChangeAnswers: () => void;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);

  const org = page.orgName;
  const selected = pickedFor(page, child, answers);
  const division = page.divisions.find((d) => d.id === selected) ?? null;
  const line = child.waitlist;
  const words = sharingWordingV3({
    childFirstName: child.firstName,
    orgName: org,
    guardians: child.guardians,
    items,
  });
  const grade = answers.grade === null ? "" : gradeLine(answers.grade);
  // Nothing selected: the picked division was removed meanwhile (the error below says so).
  const summary =
    selected === null
      ? grade
      : STEPS.summary(grade, division?.name ?? STEPS.orgChooses(org), page.season.name);
  const shown = failure(error, child.firstName, page.season.name);

  return (
    <View style={styles.step} testID="signup-step-4">
      <Heading ref={headingRef}>{STEPS.check}</Heading>
      {notice ? (
        <Text tone="danger" accessibilityRole="alert" testID="register-notice">
          {notice}
        </Text>
      ) : null}
      <Tappable
        label={`${fullName(child)}, ${summary}. ${STEPS.change}`}
        disabled={busy}
        onPress={onChangeAnswers}
        testID="register-summary"
      >
        <View style={styles.summary}>
          <View style={styles.who}>
            {slot === undefined ? null : <ChildMark name={child.firstName} colorSlot={slot} />}
            <View style={styles.words}>
              <Text variant="label">{fullName(child)}</Text>
              <Text tone="muted">{summary}</Text>
            </View>
          </View>
          <Text variant="label" underline>
            {STEPS.change}
          </Text>
        </View>
      </Tappable>
      {line && line.divisionId !== selected ? (
        <Text testID="register-leaves-line">
          {JOIN.leavesLine(child.firstName, line.divisionName)}
        </Text>
      ) : null}
      <Card>
        <Heading level="heading" testID="register-sharing-heading">
          {words.heading}
        </Heading>
        <Line testID="register-sharing-child">
          <Text variant="label">{words.child}</Text>
          <Text tone="muted" testID="register-sharing-asked">
            {words.asked.join(", ")}
          </Text>
        </Line>
        {child.guardians.map((g, i) => {
          const line = words.guardians[i];
          return line ? (
            // Two guardians can share a name; the list never reorders while it is read.
            // biome-ignore lint/suspicious/noArrayIndexKey: no id is sent for a guardian
            <Line key={`${i}-${g.lastName}`} testID="register-sharing-guardian">
              <Text variant="label">{line.name}</Text>
              <Text tone="muted">{line.detail}</Text>
            </Line>
          ) : null;
        })}
        <Text testID="register-sharing-coaches">{words.coaches}</Text>
        <Text tone="muted" testID="register-sharing-closing">
          {words.closing}
        </Text>
      </Card>
      <FeeNote testID="register-fee-note">
        {page.fee === null ? (
          <Text tone="muted">{SIGN_UP.fees(org)}</Text>
        ) : (
          <>
            <Text variant="label">{SIGN_UP_FEE.line(page.fee.amountCents)}</Text>
            <Text tone="muted">
              {page.fee.cardPayments
                ? SIGN_UP_FEE.nowOrLater(child.firstName)
                : SIGN_UP_FEE.directLater(org, child.firstName)}
            </Text>
          </>
        )}
      </FeeNote>
      {shown === null ? null : shown.offline ? (
        <Banner kind="offline" message={shown.message} onRetry={onRetry} />
      ) : (
        <AlertText message={shown.message} testID="register-error" />
      )}
    </View>
  );
}

function Line({ children, testID }: { children: ReactNode; testID: string }) {
  const styles = useStyles();
  return (
    <View style={styles.line} testID={testID}>
      <Icon name="check" color="success" />
      <View style={styles.words}>{children}</View>
    </View>
  );
}

function failure(
  error: unknown,
  child: string,
  season: string,
): { offline: boolean; message: string } | null {
  if (!error) return null;
  const say = (message: string) => ({ offline: false, message });
  if (isApiError(error, "already_registered")) return say(FORM.alreadyRegistered(child, season));
  if (isApiError(error, "registration_closed")) return say(FORM.closed(season));
  if (isApiError(error, "gone") && error.fields?.divisionId) return say(FORM.divisionGone);
  if (isApiError(error) && error.status === 404) return say(FORM.linkGone);
  return describeError(error);
}
