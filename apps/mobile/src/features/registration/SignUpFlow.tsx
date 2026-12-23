import type { RegisterRequest } from "@sm/contracts";
import { SHARING_WORDING_VERSION } from "@sm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import { focusNode, useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError, NetworkError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { clearPendingInvite, loadPendingInviteEntry } from "@/auth/pendingInvite";
import { FIND } from "@/features/clubs/wording";
import { LoadError } from "@/features/common/errors";
import { Button, Heading, Screen, Text } from "@/ui";
import { markPayAfterRegister } from "./payAfterRegister";
import { registrationApi } from "./registrationApi";
import { SignUpCheck } from "./SignUpCheck";
import { ContinueButton, SignUpDivision } from "./SignUpDivision";
import { SignUpSeason } from "./SignUpSeason";
import { SignUpTop } from "./SignUpTop";
import {
  type Answers,
  divisionChoice,
  LET_ORG_CHOOSE,
  NO_ANSWERS,
  type OpenPage,
  requestFor,
  type Step,
  type Tried,
} from "./signUpAnswers";
import { useDoubleTapGuard } from "./useDoubleTapGuard";
import { useLeaveSignUp } from "./useLeaveSignUp";
import { useRegistrationLink } from "./useRegistrationQueries";
import { FORM, SIGN_UP } from "./wording";

/** Back waits for the answer while a sign-up is sent, so a stalled connection must end: then the offline banner, and Try again. */
const SEND_LIMIT_MS = 20_000;

function sendWithinLimit(body: RegisterRequest) {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new NetworkError()), SEND_LIMIT_MS);
  });
  return Promise.race([registrationApi.register(body), limit]).finally(() => clearTimeout(timer));
}

/**
 * Signing a child up for a season (009, 037; H-1, H-2), opened by a registration link over the Family tab: the season and my children,
 * then grade and division, then the check and what the org will see. One route holds the three steps and each child's answers, so Back
 * keeps them. Closed, not-yet-open and unknown links say so and offer nothing (an unknown code reveals nothing). The season is read
 * again on return, so a child added meanwhile appears; a link that closes after step 1 keeps the step, and the send is refused.
 * Afterwards the page is replaced by the child's page (`dismissTo` Family, then push), and by the pay step over it when a fee is owed
 * and the org takes cards. The pending link saved across sign-in is cleared once the page has loaded.
 */
export function SignUpFlow({
  code,
  onDirty,
}: {
  code: string;
  /** Told whether there are answers to lose (`SignUpPage` asks before it shows another link's season). */
  onDirty: (dirty: boolean) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useRegistrationLink(code);
  const kids = useQuery({ queryKey: queryKeys.children, queryFn: api.listChildren });
  const slots = useMemo(
    () => new Map((kids.data?.children ?? []).map((k) => [k.id, k.colorSlot])),
    [kids.data],
  );
  useRefreshOnFocus(query.refetch);

  const [step, setStep] = useState<Step>(1);
  const [childId, setChildId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Readonly<Record<string, Answers>>>({});
  const tried = useRef(new Map<string, Tried>());
  // The page leaves on the render after a sign-up, when the guard is off: leaving from the request's own callback let the guard hold
  // the pop and repeat it after the push, which popped the child's page too (release blocker 25).
  const [registered, setRegistered] = useState<{ id: string; childId: string } | null>(null);

  // The last open page: steps 2 and 3 keep their words when the link closes while they are being filled in.
  const lastOpen = useRef<OpenPage | null>(null);
  if (query.data?.state === "open") lastOpen.current = query.data;
  const page = lastOpen.current;
  const child = page?.children.find((c) => c.id === childId) ?? null;
  // A child who is no longer mine has no step 2 or 3.
  const at: Step = child === null ? 1 : step;
  const mine = (child && answers[child.id]) ?? NO_ANSWERS;

  const register = useMutation({
    mutationFn: sendWithinLimit,
    onSuccess: (done, sent) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.childRegistrations(sent.childId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.childActivity(sent.childId) });
      // This page is being popped: marked stale (its next visit reads again), not read now.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.registrationLink(code),
        refetchType: "none",
      });
      setRegistered({ id: done.registrationId, childId: sent.childId });
    },
    onError: (error) => {
      // Refused (already registered, closed, a removed division): what this page shows is out of date, step 1 included.
      if (isApiError(error)) void query.refetch();
    },
  });

  const go = (next: Step) => {
    register.reset();
    setStep(next);
  };
  const busy = register.isPending;
  // A child who has been registered meanwhile leaves nothing to lose.
  const open = new Set(page?.children.filter((c) => c.registration === null).map((c) => c.id));
  const dirty = Object.entries(answers).some(([id, a]) => a.grade !== null && open.has(id));
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  // Step 3's button appears about where step 2's was: the second tap of a double tap must not agree to words not yet read.
  const tooSoon = useDoubleTapGuard(at === 3);
  const { backTestID, back, close, dialog } = useLeaveSignUp({
    code,
    step: at,
    busy,
    dirty,
    done: registered !== null,
    onStepBack: () => go(at === 3 ? 2 : 1),
  });

  const submit = () => {
    if (!page || !child || mine.grade === null) return;
    const { selected } = divisionChoice(page, child, mine);
    if (selected === null) return;
    const divisionId = selected === LET_ORG_CHOOSE ? null : selected;
    const request = requestFor(
      tried.current.get(child.id),
      { grade: mine.grade, divisionId },
      randomUUID,
    );
    tried.current.set(child.id, request);
    register.mutate({
      ...request,
      code,
      childId: child.id,
      sharingWordingVersion: SHARING_WORDING_VERSION,
    });
  };

  const takesCards = page?.fee?.cardPayments === true;
  useEffect(() => {
    if (registered === null) return;
    router.dismissTo("/(tabs)/kids");
    router.push({
      pathname: "/(tabs)/kids/[childId]",
      params: { childId: registered.childId, registered: registered.id },
    });
    if (takesCards) {
      markPayAfterRegister(registered.id);
      router.push({
        pathname: "/(tabs)/kids/[childId]/pay",
        params: {
          childId: registered.childId,
          registrationId: registered.id,
          from: "register",
        },
      });
    }
  }, [registered, router, takesCards]);

  const loaded = query.isSuccess;
  useEffect(() => {
    if (!loaded) return;
    void (async () => {
      if ((await loadPendingInviteEntry())?.kind === "registration") await clearPendingInvite();
    })();
  }, [loaded]);

  // Step 1 opens on its heading; Back to it returns to the child's Register button.
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const registerButtons = useRef(new Map<string, unknown>());
  useFocusWhenReady(headingRef, loaded);
  const came = useRef<Step>(1);
  useEffect(() => {
    if (at === 1 && came.current !== 1)
      focusNode((childId && registerButtons.current.get(childId)) || headingRef.current);
    came.current = at;
  }, [at, childId]);

  const header = <Stack.Screen options={{ headerShown: false }} />;

  if (at === 2 && page && child) {
    return (
      <Screen
        key="2"
        scroll
        headerless
        footer={
          <ContinueButton
            page={page}
            child={child}
            answers={mine}
            onContinue={(settled) => {
              setAnswers((all) => ({ ...all, [child.id]: settled }));
              go(3);
            }}
          />
        }
      >
        {header}
        <SignUpTop step={2} onBack={back} onClose={close} />
        <SignUpDivision
          page={page}
          child={child}
          slot={slots.get(child.id)}
          answers={mine}
          onChange={(next) => setAnswers((all) => ({ ...all, [child.id]: next }))}
        />
        {dialog}
      </Screen>
    );
  }

  if (at === 3 && page && child) {
    return (
      <Screen
        key="3"
        scroll
        headerless
        // Never over the words it agrees to: the button comes after them (037 A3).
        footerFloats={false}
        footer={
          <Button
            large
            label={FORM.submit(child.firstName)}
            testID="register-submit"
            disabled={divisionChoice(page, child, mine).selected === null}
            loading={busy}
            onPress={() => {
              if (!tooSoon()) submit();
            }}
          />
        }
      >
        {header}
        <SignUpTop step={3} busy={busy} onBack={back} />
        <SignUpCheck
          page={page}
          child={child}
          slot={slots.get(child.id)}
          answers={mine}
          busy={busy}
          error={register.error}
          onChangeAnswers={() => go(2)}
          onRetry={submit}
        />
        {dialog}
      </Screen>
    );
  }

  const data = query.data;
  return (
    <Screen key="1" scroll headerless>
      {header}
      <SignUpTop step={data?.state === "open" ? 1 : null} backTestID={backTestID} onBack={back} />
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
      {data && data.state !== "open" ? (
        // 046 A7. `dismissTo`: back to a search already under this page, else in this dead page's place.
        <Button
          variant="secondary"
          label={FIND.title}
          testID="signup-find"
          onPress={() => router.dismissTo("/(tabs)/kids/find")}
        />
      ) : null}
      {data?.state === "open" ? (
        <SignUpSeason
          page={data}
          slots={slots}
          headingRef={headingRef}
          registerRef={(id) => (node) => {
            if (node) registerButtons.current.set(id, node);
            else registerButtons.current.delete(id);
          }}
          onRegister={(c) => {
            setChildId(c.id);
            go(2);
          }}
          onAddChild={() => router.push("/(tabs)/kids/add")}
        />
      ) : null}
      {dialog}
    </Screen>
  );
}
