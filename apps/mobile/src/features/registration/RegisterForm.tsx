import type { LinkChild, RegistrationLinkPage } from "@sm/contracts";
import {
  divisionSummary,
  isOutsideRange,
  preselect,
  recommendDivisions,
  SCHOOL_GRADES,
  type SchoolGrade,
  SHARING_WORDING_VERSION,
  schoolYearLabel,
  sharingLines,
} from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { AlertText, describeError, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { Banner, Button, Heading, makeStyles, RadioGroup, RadioOption, Screen, Text } from "@/ui";
import { markPayAfterRegister } from "./payAfterRegister";
import { registrationApi } from "./registrationApi";
import { useRegistrationLink } from "./useRegistrationQueries";
import { FORM, SIGN_UP, schoolGradeLabel } from "./wording";

const NONE = "none";
const useStyles = makeStyles((t) => ({ section: { gap: t.space.sm } }));

type Open = Extract<RegistrationLinkPage, { state: "open" }>;
/** The name the form uses: the first name (the same name the org sees and the notices use; a preferred name is not what the registration records). */
const displayName = (c: LinkChild): string => c.firstName;

/**
 * The register form (G1, G3; US1-4..6, FR-006..FR-008, SC-003): the child's grade for the school year the season's "as of" date falls
 * in, then every division of the season (recommended ones tagged, one preselected when exactly one fits, "let <org> choose" when none
 * does, nothing when two or more do; any may be picked, with a note when it is outside its range), then exactly what the org will see,
 * then Register. The registration id is made when the form opens and sent on every retry (ADR 0014). On success the form and the link
 * page are replaced by the child's page (`dismissTo` Kids, then push the child with `registered=<id>`). Focus: the grade question.
 * Leaving after a grade is picked asks "Discard changes?" (not from the Kids tab: nothing has been saved).
 */
export function RegisterForm({ childId, code }: { childId: string; code: string }) {
  const link = useRegistrationLink(code);
  // The last open page, so the form keeps its words when the link closes while it is being filled in.
  const lastOpen = useRef<Open | null>(null);
  if (link.data?.state === "open") lastOpen.current = link.data;
  const page = lastOpen.current;
  const child = page?.children.find((c) => c.id === childId) ?? null;
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: SIGN_UP.title }} />
      {link.isError ? <LoadError error={link.error} onRetry={() => void link.refetch()} /> : null}
      {link.isSuccess && (page === null || child === null) ? (
        <Text testID="register-unavailable">{SIGN_UP.unavailable}</Text>
      ) : null}
      {page && child ? <Form page={page} child={child} code={code} /> : null}
    </Screen>
  );
}

function Form({ page, child, code }: { page: Open; child: LinkChild; code: string }) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [id] = useState(() => randomUUID());
  const [grade, setGrade] = useState<SchoolGrade | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const gradeRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(gradeRef, true);
  // The id of the registration just made: the form leaves on the render after it, when the guard is off. Leaving in
  // onSuccess itself let the guard catch the pop and replay it after the push, which popped the child's page too and
  // left the Kids list (release blocker 25).
  const [registered, setRegistered] = useState<string | null>(null);
  const { dialog, markSaved } = useDiscardGuard(grade !== null && registered === null, {
    discardOnTabTap: true,
  });

  const name = displayName(child);
  const org = page.orgName;
  const seasonName = page.season.name;
  const recommended = grade ? recommendDivisions(page.divisions, grade, child.ageOnAsOf) : [];
  const pre = grade ? preselect(recommended) : null;
  const selected = picked ?? (pre === "let_org_choose" ? NONE : pre);
  const division = page.divisions.find((d) => d.id === selected) ?? null;
  const offRange =
    grade !== null && division !== null && isOutsideRange(division, grade, child.ageOnAsOf);

  const register = useMutation({
    mutationFn: () => {
      if (grade === null || selected === null) throw new Error("not ready");
      return registrationApi.register({
        id,
        code,
        childId: child.id,
        grade,
        divisionId: selected === NONE ? null : selected,
        sharingWordingVersion: SHARING_WORDING_VERSION,
      });
    },
    onSuccess: async (done) => {
      markSaved();
      void queryClient.invalidateQueries({ queryKey: queryKeys.childRegistrations(child.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.childActivity(child.id) });
      // The link page is being popped: marked stale (its next visit refetches), not refetched now.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.registrationLink(code),
        refetchType: "none",
      });
      setRegistered(done.registrationId);
    },
  });

  // The form and the link page are replaced by the child's page: back from it is the Kids list. 013: a season with a fee the org can take
  // by card goes on to the pay step, over the child's page (Pay later or Back returns to it).
  const takesCards = page.fee?.cardPayments === true;
  useEffect(() => {
    if (registered === null) return;
    router.dismissTo("/(tabs)/kids");
    router.push({
      pathname: "/(tabs)/kids/[childId]",
      params: { childId: child.id, registered },
    });
    if (takesCards) {
      markPayAfterRegister(registered);
      router.push({
        pathname: "/(tabs)/kids/[childId]/pay",
        params: { childId: child.id, registrationId: registered, from: "register" },
      });
    }
  }, [registered, router, child.id, takesCards]);

  const failure = register.error;
  const failureText = (): { offline: boolean; message: string } | null => {
    if (!failure) return null;
    if (isApiError(failure, "already_registered"))
      return { offline: false, message: FORM.alreadyRegistered(name, seasonName) };
    if (isApiError(failure, "registration_closed"))
      return { offline: false, message: FORM.closed(seasonName) };
    if (isApiError(failure, "gone") && failure.fields?.divisionId)
      return { offline: false, message: FORM.divisionGone };
    if (isApiError(failure) && failure.status === 404)
      return { offline: false, message: FORM.linkGone };
    return describeError(failure);
  };
  const shown = failureText();

  return (
    <>
      <Heading testID="register-heading">{FORM.heading(name)}</Heading>
      <View style={styles.section}>
        <Heading ref={gradeRef} level="heading" testID="register-grade">
          {FORM.gradeQuestion(name, schoolYearLabel(page.season.ageAsOf))}
        </Heading>
        <RadioGroup label={FORM.gradeQuestion(name, schoolYearLabel(page.season.ageAsOf))}>
          {SCHOOL_GRADES.map((g) => (
            <RadioOption
              key={g}
              testID={`register-grade-${g}`}
              label={schoolGradeLabel(g)}
              selected={grade === g}
              onPress={() => {
                setGrade(g);
                setPicked(null);
              }}
            />
          ))}
        </RadioGroup>
      </View>
      {grade !== null ? (
        <View style={styles.section}>
          <Heading level="heading">{FORM.divisionHeading}</Heading>
          {recommended.length === 0 ? (
            <Text tone="muted" testID="register-fit-note">
              {FORM.noFit(grade, seasonName)}
            </Text>
          ) : null}
          <RadioGroup label={FORM.divisionHeading}>
            {page.divisions.map((d) => {
              const fits = recommended.some((r) => r.id === d.id);
              return (
                <RadioOption
                  key={d.id}
                  testID={`register-division-${d.id}`}
                  label={d.name}
                  caption={divisionSummary(d, page.season.ageAsOf)}
                  selected={selected === d.id}
                  onPress={() => setPicked(d.id)}
                  {...(fits
                    ? { badge: FORM.recommended, badgeTestID: `register-recommended-${d.id}` }
                    : null)}
                />
              );
            })}
            <RadioOption
              testID={`register-division-${NONE}`}
              label={FORM.letOrgChoose(org)}
              selected={selected === NONE}
              onPress={() => setPicked(NONE)}
            />
          </RadioGroup>
          {offRange && division ? (
            <Text tone="muted" testID="register-offrange-note">
              {FORM.offRange(
                division.name,
                division.basis,
                division.rangeFrom,
                division.rangeTo,
                org,
                name,
              )}
            </Text>
          ) : null}
          <Text tone="muted" testID="register-move-note">
            {FORM.canMove(org, name)}
          </Text>
        </View>
      ) : null}
      <View style={styles.section}>
        {sharingLines({ childFirstName: name, orgName: org, guardians: child.guardians }).map(
          (line) => (
            <Text key={line} testID="register-sharing-line">
              {line}
            </Text>
          ),
        )}
      </View>
      {shown?.offline ? (
        <Banner kind="offline" message={shown.message} onRetry={() => register.mutate()} />
      ) : shown ? (
        <AlertText message={shown.message} testID="register-error" />
      ) : null}
      <Button
        label={FORM.submit(name)}
        testID="register-submit"
        disabled={grade === null || selected === null}
        loading={register.isPending}
        onPress={() => register.mutate()}
      />
      {dialog}
    </>
  );
}
