import type { LinkChild, RegistrationLinkPage } from "@sm/contracts";
import { divisionSummary, formatDateRange, SPORT_LABELS } from "@sm/domain";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, createRef, type RefObject, useEffect, useRef } from "react";
import { View } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { clearPendingInvite, loadPendingInviteEntry } from "@/auth/pendingInvite";
import { LoadError } from "@/features/common/errors";
import { SignUpFeeCard } from "@/features/fees/SignUpFeeCard";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { Button, Card, Heading, makeStyles, Row, Screen, Text } from "@/ui";
import { useRegistrationLink } from "./useRegistrationQueries";
import { SIGN_UP } from "./wording";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  child: { gap: t.space.sm },
}));

type Open = Extract<RegistrationLinkPage, { state: "open" }>;
type ChildRef = RefObject<ComponentRef<typeof Button> | null>;

/** The words a child's row says: "Leo Ortega" (the child's own names; a preferred name is not the org's to see). */
const fullName = (c: LinkChild): string => `${c.firstName} ${c.lastName}`;

/**
 * The season sign-up (link) page (F1; US1-2, FR-004, FR-005, FR-022): opened by a registration link over the Kids tab. Shows only the
 * org's name and the season's public details (name, sport, dates, divisions, close date), then the signed-in adult's own children,
 * each with Register or "Already registered · <division>". Closed, not-yet-open and unknown links say so and offer no Register
 * (an unknown code reveals nothing). Focus: the season heading. Refetches on return, so a child added meanwhile appears.
 * The pending link saved across sign-in is cleared once the page has loaded.
 */
export function SignUpPage({ code }: { code: string }) {
  const router = useRouter();
  // Opened from Needs you on Home (016): Back returns to Home.
  const originBack = useOriginBack(code);
  const query = useRegistrationLink(code);
  const data = query.data;
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const noFallback = useRef<unknown>(null);
  const rememberOpener = useReturnFocus(noFallback as RefObject<unknown>);
  const registerRefs = useRef(new Map<string, ChildRef>());
  useFocusWhenReady(headingRef, query.isSuccess);
  useRefreshOnFocus(query.refetch);

  const loaded = query.isSuccess;
  useEffect(() => {
    if (!loaded) return;
    void (async () => {
      if ((await loadPendingInviteEntry())?.kind === "registration") await clearPendingInvite();
    })();
  }, [loaded]);

  const registerRef = (id: string): ChildRef => {
    let ref = registerRefs.current.get(id);
    if (!ref) {
      ref = createRef();
      registerRefs.current.set(id, ref);
    }
    return ref;
  };

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: SIGN_UP.title, ...originBack }} />
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {data?.state === "invalid" ? (
        <Heading ref={headingRef} testID="signup-invalid">
          {SIGN_UP.invalid}
        </Heading>
      ) : null}
      {data?.state === "closed" || data?.state === "not_open" ? (
        <>
          <Heading
            ref={headingRef}
            testID={data.state === "closed" ? "signup-closed" : "signup-not-open"}
          >
            {data.state === "closed"
              ? SIGN_UP.closed(data.seasonName)
              : SIGN_UP.notOpen(data.seasonName)}
          </Heading>
          <Text testID="signup-org">{data.orgName}</Text>
        </>
      ) : null}
      {data?.state === "open" ? (
        <OpenPage
          page={data}
          headingRef={headingRef}
          registerRef={registerRef}
          onRegister={(c) => {
            rememberOpener(registerRef(c.id) as RefObject<unknown>);
            router.push({
              pathname: "/(tabs)/kids/sign-up/[childId]",
              params: { childId: c.id, c: code },
            });
          }}
          onAddChild={() => router.push("/(tabs)/kids/add")}
        />
      ) : null}
    </Screen>
  );
}

function OpenPage({
  page,
  headingRef,
  registerRef,
  onRegister,
  onAddChild,
}: {
  page: Open;
  headingRef: RefObject<ComponentRef<typeof Text> | null>;
  registerRef: (id: string) => ChildRef;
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
        <Text testID="signup-org">{page.orgName}</Text>
        <Text tone="muted" testID="signup-meta">
          {`${SPORT_LABELS[season.sport]} · ${formatDateRange(season.startDate, season.endDate)}`}
        </Text>
        <Text tone="muted" testID="signup-asof">
          {SIGN_UP.asOf(season.ageAsOf)}
        </Text>
      </View>
      <Card>
        <Heading level="heading">{SIGN_UP.divisions}</Heading>
        {page.divisions.map((d) => (
          <Row
            key={d.id}
            testID="signup-division-row"
            title={d.name}
            subtitle={divisionSummary(d, season.ageAsOf)}
          />
        ))}
        <Text testID="signup-closes">{SIGN_UP.closes(page.closeDate)}</Text>
        {page.fee === null ? (
          <Text tone="muted" testID="signup-fees">
            {SIGN_UP.fees(page.orgName)}
          </Text>
        ) : null}
      </Card>
      {page.fee !== null ? <SignUpFeeCard fee={page.fee} orgName={page.orgName} /> : null}
      <View style={styles.section}>
        <Heading level="heading" testID="signup-children-heading">
          {SIGN_UP.children}
        </Heading>
        {page.children.length === 0 ? (
          <>
            <Text tone="muted" testID="signup-no-children">
              {SIGN_UP.noChildren}
            </Text>
            <Button label={SIGN_UP.addChild} testID="signup-add-child" onPress={onAddChild} />
          </>
        ) : (
          page.children.map((c) => (
            <Card key={c.id} testID="signup-child-row">
              <Text variant="label">{fullName(c)}</Text>
              {c.registration ? (
                <Text tone="muted" testID={`signup-registered-${c.id}`}>
                  {SIGN_UP.already(c.registration.divisionName)}
                </Text>
              ) : (
                <Button
                  ref={registerRef(c.id)}
                  label={SIGN_UP.register}
                  accessibilityHint={fullName(c)}
                  testID={`signup-register-${c.id}`}
                  onPress={() => onRegister(c)}
                />
              )}
            </Card>
          ))
        )}
      </View>
    </>
  );
}
