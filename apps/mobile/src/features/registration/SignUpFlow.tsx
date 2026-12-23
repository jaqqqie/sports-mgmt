import type { ChildDetails, JoinWaitlistRequest, RegisterRequest } from "@sm/contracts";
import {
  type ChildItem,
  gradeNow,
  isChildItem,
  SCHOOL_GRADES,
  SHARING_WORDING_VERSION,
  WAITLIST_SHARING_VERSION,
} from "@sm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import { announce } from "@/a11y/announce";
import { focusNode, useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError, NetworkError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { clearPendingInvite, loadPendingInviteEntry } from "@/auth/pendingInvite";
import { FIND } from "@/features/clubs/wording";
import { ActionError, AlertText, LoadError } from "@/features/common/errors";
import { JoinWaitlist } from "@/features/waitlist/JoinWaitlist";
import { waitlistApi } from "@/features/waitlist/waitlistApi";
import { JOIN } from "@/features/waitlist/wording";
import { SignStep } from "@/features/waivers/SignStep";
import {
  type ChildPapers,
  EMPTY_PAPER,
  hasPapers,
  leftToSign,
  signaturesOf,
} from "@/features/waivers/signDraft";
import { SIGN } from "@/features/waivers/wording";
import { Button, Heading, Placeholder, Screen, Text } from "@/ui";
import {
  checkDetails,
  type DetailsDraft,
  editsDiffer,
  type ItemErrors,
  movedSince,
  NO_DETAILS,
  rebase,
  type Settled,
  settle,
  touched,
  unsent,
} from "./detailsModel";
import { DETAILS, ITEM_LABELS } from "./detailsWording";
import { markPayAfterRegister } from "./payAfterRegister";
import { registrationApi } from "./registrationApi";
import { SignUpCheck } from "./SignUpCheck";
import { SignUpDetails } from "./SignUpDetails";
import { ContinueButton, SignUpDivision } from "./SignUpDivision";
import { SignUpSeason } from "./SignUpSeason";
import { SignUpTop } from "./SignUpTop";
import {
  type Answers,
  divisionChoice,
  type FlowStage,
  LET_ORG_CHOOSE,
  NO_ANSWERS,
  type OpenPage,
  pickedFor,
  requestFor,
  type Step,
  stagesOf,
  type Tried,
} from "./signUpAnswers";
import { useDoubleTapGuard } from "./useDoubleTapGuard";
import { useLeaveSignUp } from "./useLeaveSignUp";
import { useChildDetails, useRegistrationLink } from "./useRegistrationQueries";
import { FORM, SIGN_UP } from "./wording";

/** Back waits for the answer while a sign-up is sent, so a stalled connection must end: then the offline banner, and Try again. */
const SEND_LIMIT_MS = 20_000;

function withinLimit<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new NetworkError()), SEND_LIMIT_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}
const sendWithinLimit = (body: RegisterRequest) => withinLimit(registrationApi.register(body));

/** 049: what a 422 names when a signature was refused. */
const SIGNATURE_KEYS = ["typedName", "childTypedName", "answer", "signatures"];

/** The items and answers of a season a 422 can name (047). */
const ANSWER_KEYS = [
  "jersey",
  "pants",
  "tshirt",
  "shorts",
  "headIn",
  "heightIn",
  "weightLb",
  "tackleSeasons",
  "jerseyNumbers",
  "volunteer",
  "siblingsTogether",
];

type Problems = {
  errors: ItemErrors;
  season: Readonly<Record<string, string>>;
  notice: string | null;
  changed: readonly ChildItem[];
};
const NO_PROBLEMS: Problems = { errors: {}, season: {}, notice: null, changed: [] };

/**
 * Signing a child up for a season (009, 037; H-1, H-2), opened by a registration link over the Family tab: the season and my children,
 * then grade and division, the child's details (047), the papers to sign (049, when the season has some), then the check and what the org will see. One route holds the steps and
 * each child's answers, so Back keeps them; nothing typed is stored on the phone. Closed, not-yet-open and unknown links say so and offer nothing (an unknown code reveals nothing). The season is read
 * again on return, so a child added meanwhile appears; a link that closes after step 1 keeps the step, and the send is refused.
 * 050: a full division with a waitlist opens the join page in place of the details step; a refusal for want of a place goes back to
 * step 2 with the page read again, keeping what was typed.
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

  const [stage, setStage] = useState<FlowStage>("season");
  const [childId, setChildId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Readonly<Record<string, Answers>>>({});
  const tried = useRef(new Map<string, Tried>());
  // The page leaves on the render after a sign-up, when the guard is off: leaving from the request's own callback let the guard hold
  // the pop and repeat it after the push, which popped the child's page too (release blocker 25).
  // `id` null: joined the waitlist, so there is no registration to point at.
  const [registered, setRegistered] = useState<{ id: string | null; childId: string } | null>(null);

  // The last open page: steps 2 and 3 keep their words when the link closes while they are being filled in.
  const lastOpen = useRef<OpenPage | null>(null);
  if (query.data?.state === "open") lastOpen.current = query.data;
  const page = lastOpen.current;
  const child = page?.children.find((c) => c.id === childId) ?? null;
  const waivers = page?.waivers ?? [];
  const stages = stagesOf(waivers.length > 0);
  const chosen = (child && answers[child.id]) ?? NO_ANSWERS;

  // 047: read from step 2 on, for last time's grade, then step 3's form.
  const detailsQuery = useChildDetails(child?.id ?? "", child !== null && stage !== "season");
  const details = detailsQuery.data;
  // Last time's grade moved up, until the parent picks one.
  const lastGrade = SCHOOL_GRADES.find((g) => g === details?.last?.grade);
  const suggested =
    page && details?.last && lastGrade
      ? gradeNow(lastGrade, details.last.ageAsOf, page.season.ageAsOf)
      : null;
  const mine = chosen.grade === null ? { ...chosen, grade: suggested } : chosen;
  const choice = page && child ? divisionChoice(page, child, mine) : null;
  // A child who is no longer mine has no later step. Nor is there a sign step once the club asks for nothing, or a join page once
  // the division takes sign-ups.
  const at: FlowStage =
    child === null
      ? "season"
      : stage === "join"
        ? choice?.joining
          ? "join"
          : "division"
        : !stages.includes(stage)
          ? "check"
          : stage;
  // The join page stands where the details step would.
  const position = (at === "join" ? 3 : stages.indexOf(at) + 1) as Step;

  const [drafts, setDrafts] = useState<Readonly<Record<string, DetailsDraft>>>({});
  const draft = (child && drafts[child.id]) || NO_DETAILS;
  const setDraft = (id: string, next: DetailsDraft) => {
    setDrafts((all) => ({ ...all, [id]: next }));
  };
  const latestDrafts = useRef(drafts);
  latestDrafts.current = drafts;
  const [settled, setSettled] = useState<Readonly<Record<string, Settled>>>({});
  const ready = child ? settled[child.id] : undefined;
  const [problems, setProblems] = useState<Problems>(NO_PROBLEMS);
  // 050: why the parent is back on step 2.
  const [stepNotice, setStepNotice] = useState<string | null>(null);

  // 049: signatures are per child; what was opened holds for the whole sign-up, as the server's record of it does.
  const [papers, setPapers] = useState<Readonly<Record<string, ChildPapers>>>({});
  const childPapers: ChildPapers = (child && papers[child.id]) || {};
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const [signNotice, setSignNotice] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);

  /** Something changed or was refused: back to step 3 with the latest, keeping what was typed. */
  const backToDetails = async (
    childId: string,
    fields: Readonly<Record<string, string>>,
    seen: Partial<Record<ChildItem, number | null>>,
    why: string | null = null,
  ) => {
    const [, fresh] = await Promise.all([query.refetch(), detailsQuery.refetch()]);
    const now = fresh.data;
    const changed = now ? movedSince(now, seen) : [];
    if (now)
      setDrafts((all) => {
        const old = all[childId] ?? NO_DETAILS;
        return {
          ...all,
          [childId]: {
            ...old,
            edits: rebase(now, old.edits),
            withheld: old.withheld && !fields.addressWithheld,
          },
        };
      });
    const named = Object.keys(fields);
    const errors: Partial<Record<ChildItem, Record<string, string>>> = {};
    for (const key of named) if (isChildItem(key)) errors[key] = { _: DETAILS.checkItem };
    setProblems({
      errors,
      season: Object.fromEntries(
        named.filter((k) => ANSWER_KEYS.includes(k)).map((k) => [k, DETAILS.checkItem]),
      ),
      notice:
        why ??
        (fields.questions
          ? DETAILS.questionsChanged
          : fields.details
            ? DETAILS.detailsChanged(changed.map((i) => ITEM_LABELS[i]))
            : DETAILS.fix),
      changed,
    });
    setStage("details");
  };

  /** 049: the papers changed under a sign-up: read them again, then show what is left to sign. */
  const backToPapers = async () => {
    setReloading(true);
    const { data } = await query.refetch();
    setReloading(false);
    const asked = data?.state === "open" ? data.waivers.length > 0 : waivers.length > 0;
    setSignNotice(asked ? SIGN.papersChanged : SIGN.papersGone);
    setStage(asked ? "sign" : "check");
  };

  /** 050: what was chosen can't be had any more: read the season again and show step 2, keeping what was typed. */
  const backToDivision = async (why: (fresh: OpenPage) => string) => {
    setReloading(true);
    const { data } = await query.refetch();
    setReloading(false);
    const fresh = data?.state === "open" ? data : lastOpen.current;
    setStepNotice(fresh ? why(fresh) : null);
    setStage("division");
  };
  const nameOf = (fresh: OpenPage, divisionId: string) =>
    fresh.divisions.find((d) => d.id === divisionId)?.name ??
    page?.divisions.find((d) => d.id === divisionId)?.name ??
    null;

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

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
    onError: (error, sent) => {
      if (isApiError(error)) {
        const fields = error.fields ?? {};
        if (error.code === "division_full") {
          register.reset();
          void backToDivision((fresh) =>
            JOIN.nowFull(sent.divisionId === null ? null : nameOf(fresh, sent.divisionId)),
          );
          return;
        }
        const stale = error.code === "edit_conflict" && (fields.questions || fields.details);
        const named =
          error.code === "validation_failed" &&
          Object.keys(fields).some(
            (k) => isChildItem(k) || ANSWER_KEYS.includes(k) || k === "addressWithheld",
          );
        if (stale || named) {
          register.reset();
          void backToDetails(sent.childId, fields, sent.details?.seen ?? {});
          return;
        }
        if (error.code === "edit_conflict" && fields.waivers) {
          register.reset();
          void backToPapers();
          return;
        }
        if (error.code === "waiver_not_opened") {
          // The server's record of the opening is gone (over a day old): that paper is opened and signed again.
          const stale = waivers.filter((w) => fields[w.kind]);
          setOpened((all) => new Set([...all].filter((id) => stale.every((w) => w.fileId !== id))));
          setPapers((all) => {
            const next = { ...all[sent.childId] };
            for (const w of stale) next[w.kind] = { ...(next[w.kind] ?? EMPTY_PAPER), done: null };
            return { ...all, [sent.childId]: next };
          });
          register.reset();
          setSignNotice(SIGN.notOpened);
          setStage("sign");
          return;
        }
        if (
          error.code === "validation_failed" &&
          SIGNATURE_KEYS.some((k) => fields[k] !== undefined)
        ) {
          setPapers((all) => {
            const next = { ...all[sent.childId] };
            for (const w of waivers)
              next[w.kind] = { ...(next[w.kind] ?? EMPTY_PAPER), done: null };
            return { ...all, [sent.childId]: next };
          });
          register.reset();
          setSignNotice(SIGN.fix);
          setStage("sign");
          return;
        }
        // Refused (already registered, closed, a removed division): what this page shows is out of date, step 1 included.
        void query.refetch();
      }
    },
  });

  // 050: one id per child while the grade and division stand (ADR 0014).
  const joins = useRef(new Map<string, JoinWaitlistRequest>());
  const join = useMutation({
    mutationFn: (body: JoinWaitlistRequest) => withinLimit(waitlistApi.join(body)),
    onSuccess: (_done, sent) => {
      for (const queryKey of [
        queryKeys.childRegistrations(sent.childId),
        queryKeys.childActivity(sent.childId),
        queryKeys.needsYou,
      ])
        void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.registrationLink(code),
        refetchType: "none",
      });
      const name = page?.children.find((c) => c.id === sent.childId)?.firstName ?? "";
      const division = page?.divisions.find((d) => d.id === sent.divisionId)?.name ?? "";
      announce(JOIN.joined(name, division));
      setRegistered({ id: null, childId: sent.childId });
    },
    onError: (error, sent) => {
      if (!isApiError(error)) return;
      const who = page?.children.find((c) => c.id === sent.childId)?.firstName ?? "";
      const say = (fresh: OpenPage) => nameOf(fresh, sent.divisionId) ?? "";
      const why: ((fresh: OpenPage) => string) | null =
        error.code === "already_waiting"
          ? () => JOIN.already(who)
          : error.code === "division_open"
            ? (fresh) => JOIN.nowOpen(say(fresh), who)
            : error.code === "waitlist_off"
              ? (fresh) => JOIN.off(say(fresh))
              : error.code === "gone" && error.fields?.divisionId
                ? () => FORM.divisionGone
                : null;
      // The first send went through and its entry has ended since: the next try is a new request.
      const ended = error.code === "gone" && !error.fields?.divisionId;
      if (ended) {
        joins.current.delete(sent.childId);
        for (const queryKey of [
          queryKeys.childRegistrations(sent.childId),
          queryKeys.childActivity(sent.childId),
          queryKeys.needsYou,
        ])
          void queryClient.invalidateQueries({ queryKey });
        join.reset();
        void backToDivision(() => JOIN.ended(who));
      } else if (why) {
        join.reset();
        void backToDivision(why);
      } else void query.refetch();
    },
  });

  const sendJoin = () => {
    const divisionId = choice?.selected;
    if (!child || mine.grade === null || !divisionId) return;
    const last = joins.current.get(child.id);
    const id =
      last && last.grade === mine.grade && last.divisionId === divisionId ? last.id : randomUUID();
    const body: JoinWaitlistRequest = {
      id,
      code,
      childId: child.id,
      grade: mine.grade,
      divisionId,
      sharingWordingVersion: WAITLIST_SHARING_VERSION,
    };
    joins.current.set(child.id, body);
    join.mutate(body);
  };

  const go = (next: FlowStage) => {
    join.reset();
    setStepNotice(null);
    register.reset();
    setSaveError(null);
    setSignNotice(null);
    setStage(next);
  };
  const busy = register.isPending || join.isPending || saving || reloading;
  const unsigned = leftToSign(waivers, childPapers);
  // Never a check with a paper unsigned: one that changed while the parent was on it sends them back.
  if (at === "check" && unsigned > 0) {
    setSignNotice(SIGN.papersChanged);
    setStage("sign");
  }
  // A child who has been registered meanwhile leaves nothing to lose.
  const open = new Set(page?.children.filter((c) => c.registration === null).map((c) => c.id));
  const dirty =
    Object.entries(answers).some(([id, a]) => a.grade !== null && open.has(id)) ||
    Object.entries(drafts).some(([id, d]) => touched(d) && open.has(id)) ||
    Object.entries(papers).some(([id, p]) => hasPapers(p) && open.has(id));
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  // Each step's button appears about where the last one's was: the second tap of a double tap must not agree to words not yet read.
  const tooSoon = useDoubleTapGuard(at === "check" || at === "join");
  const { backTestID, back, close, dialog } = useLeaveSignUp({
    code,
    step: position,
    busy,
    dirty,
    done: registered !== null,
    onStepBack: () => go(at === "join" ? "division" : (stages[position - 2] ?? "season")),
  });

  /** Step 3's Continue: changed child items are saved first, then the check. */
  const toCheck = async () => {
    if (!page || !child || !details || saving) return;
    const found = checkDetails(page.questions.items, details, draft);
    setSaveError(null);
    if (!found.ok) {
      setProblems({
        errors: found.errors,
        season: found.seasonErrors,
        notice: DETAILS.fix,
        changed: [],
      });
      return;
    }
    const childId = child.id;
    const questions = page.questions;
    let stored: ChildDetails = details;
    if (Object.keys(found.changes).length > 0) {
      setSaving(true);
      try {
        stored = await withinLimit(
          registrationApi.saveChildDetails(childId, { items: found.changes }),
        );
        queryClient.setQueryData(queryKeys.childDetails(childId), stored);
        void queryClient.invalidateQueries({ queryKey: queryKeys.childActivity(childId) });
        // What was typed while it was saving stays, and keeps the parent here to look at it.
        const now = latestDrafts.current[childId] ?? NO_DETAILS;
        const later = unsent(draft.edits, now.edits, stored);
        setDrafts((all) => ({ ...all, [childId]: { ...now, edits: later } }));
        if (
          editsDiffer(stored, later) ||
          now.season !== draft.season ||
          now.withheld !== draft.withheld
        ) {
          setProblems(NO_PROBLEMS);
          return;
        }
      } catch (error) {
        const seen = settle(questions, details, false, {}).details.seen;
        if (isApiError(error, "edit_conflict")) {
          await backToDetails(childId, { details: "changed" }, seen);
        } else if (isApiError(error, "address_hidden")) {
          await backToDetails(childId, {}, seen, DETAILS.nowHidden);
        } else if (isApiError(error, "validation_failed") && error.fields) {
          await backToDetails(childId, error.fields, seen);
        } else setSaveError(error);
        return;
      } finally {
        setSaving(false);
      }
    }
    const next = settle(questions, stored, found.withheld, found.answers);
    setSettled((all) => ({ ...all, [childId]: next }));
    setProblems(NO_PROBLEMS);
    go(waivers.length > 0 ? "sign" : "check");
  };

  const submit = () => {
    if (!page || !child || mine.grade === null || !ready) return;
    const selected = pickedFor(page, child, mine);
    if (selected === null) return;
    const divisionId = selected === LET_ORG_CHOOSE ? null : selected;
    const signatures = signaturesOf(waivers, childPapers);
    if (signatures === null) return;
    const request = requestFor(
      tried.current.get(child.id),
      {
        grade: mine.grade,
        divisionId,
        details: ready.details,
        ...(signatures ? { signatures } : null),
      },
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
      params: registered.id
        ? { childId: registered.childId, registered: registered.id }
        : { childId: registered.childId },
    });
    if (takesCards && registered.id) {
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
  const came = useRef<FlowStage>("season");
  useEffect(() => {
    if (at === "season" && came.current !== "season")
      focusNode((childId && registerButtons.current.get(childId)) || headingRef.current);
    came.current = at;
  }, [at, childId]);

  const header = <Stack.Screen options={{ headerShown: false }} />;

  if (at === "division" && page && child) {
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
              go(divisionChoice(page, child, settled).joining ? "join" : "details");
            }}
          />
        }
      >
        {header}
        <SignUpTop step={position} total={stages.length} onBack={back} onClose={close} />
        {stepNotice ? <AlertText message={stepNotice} testID="division-notice" /> : null}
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

  if (at === "join" && page && child && choice?.division) {
    return (
      <Screen
        key="join"
        scroll
        headerless
        footerFloats={false}
        footer={
          <>
            <Button
              large
              label={JOIN.join}
              testID="waitlist-join"
              loading={busy}
              onPress={() => {
                if (!tooSoon()) sendJoin();
              }}
            />
            <Button
              variant="secondary"
              label={JOIN.other}
              testID="waitlist-other"
              disabled={busy}
              onPress={() => go("division")}
            />
          </>
        }
      >
        {header}
        <SignUpTop step={null} total={stages.length} busy={busy} onBack={back} onClose={close} />
        <JoinWaitlist
          page={page}
          child={child}
          division={choice.division}
          error={join.error}
          onRetry={sendJoin}
        />
        {dialog}
      </Screen>
    );
  }

  if (at === "details" && page && child) {
    return (
      <Screen
        key="3"
        scroll
        headerless
        keyboardPersistTaps
        footerFloats={false}
        footer={
          details ? (
            <Button
              large
              label={DETAILS.continue}
              testID="details-continue"
              loading={saving}
              onPress={() => void toCheck()}
            />
          ) : undefined
        }
      >
        {header}
        <SignUpTop
          step={position}
          total={stages.length}
          busy={busy}
          onBack={back}
          onClose={close}
        />
        {detailsQuery.isError && !details ? (
          <LoadError error={detailsQuery.error} onRetry={() => void detailsQuery.refetch()} />
        ) : null}
        {detailsQuery.isPending ? <Placeholder /> : null}
        {details ? (
          <SignUpDetails
            page={page}
            child={child}
            slot={slots.get(child.id)}
            details={details}
            draft={draft}
            errors={problems.errors}
            seasonErrors={problems.season}
            notice={problems.notice}
            changed={problems.changed}
            onChange={(next) => setDraft(child.id, next)}
          />
        ) : null}
        <ActionError error={saveError} testID="details-save-error" onRetry={() => void toCheck()} />
        {dialog}
      </Screen>
    );
  }

  if (at === "sign" && page && child && ready) {
    return (
      <Screen
        key="sign"
        scroll
        headerless
        keyboardPersistTaps
        footerFloats={false}
        footer={
          <Button
            large
            label={SIGN.continue(unsigned)}
            testID="sign-continue"
            disabled={unsigned > 0}
            onPress={() => go("check")}
          />
        }
      >
        {header}
        <SignUpTop step={position} total={stages.length} onBack={back} onClose={close} />
        <SignStep
          key={child.id}
          code={code}
          waivers={waivers}
          childFirstName={child.firstName}
          seasonName={page.season.name}
          orgName={page.orgName}
          papers={childPapers}
          opened={opened}
          notice={signNotice}
          onChange={(kind, next) =>
            setPapers((all) => ({ ...all, [child.id]: { ...all[child.id], [kind]: next } }))
          }
          onChanged={() => void backToPapers()}
          onOpened={(fileId) => setOpened((all) => new Set(all).add(fileId))}
        />
        {dialog}
      </Screen>
    );
  }

  if (at === "check" && page && child && ready) {
    return (
      <Screen
        key="4"
        scroll
        headerless
        // Never over the words it agrees to: the button comes after them (037 A3).
        footerFloats={false}
        footer={
          <Button
            large
            label={FORM.submit(child.firstName)}
            testID="register-submit"
            disabled={pickedFor(page, child, mine) === null}
            loading={busy}
            onPress={() => {
              if (!tooSoon()) submit();
            }}
          />
        }
      >
        {header}
        <SignUpTop step={position} total={stages.length} busy={busy} onBack={back} />
        <SignUpCheck
          page={page}
          child={child}
          slot={slots.get(child.id)}
          answers={mine}
          items={ready.items}
          busy={busy}
          error={register.error}
          notice={signNotice}
          onChangeAnswers={() => go("division")}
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
      <SignUpTop
        step={data?.state === "open" ? 1 : null}
        total={stages.length}
        backTestID={backTestID}
        onBack={back}
      />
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
            setProblems(NO_PROBLEMS);
            go("division");
          }}
          onAddChild={() => router.push("/(tabs)/kids/add")}
        />
      ) : null}
      {dialog}
    </Screen>
  );
}
