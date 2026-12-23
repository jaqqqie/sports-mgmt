import type { DivisionRoster, EditConflict, RegistrationDetail } from "@sm/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { TeamChoiceCard } from "@/features/rosters/TeamChoiceCard";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { seasonsApi } from "@/features/seasons/seasonsApi";
import { OverLimitDialog } from "@/features/waitlist/OverLimitDialog";
import { useOverLimitPlace } from "@/features/waitlist/useOverLimitPlace";
import { SIGNED } from "@/features/waivers/wording";
import { formatPhoneForInput } from "@/forms/phone";
import {
  Button,
  Card,
  ConfirmDialog,
  Heading,
  makeStyles,
  RadioGroup,
  RadioOption,
  Row,
  Screen,
  Text,
} from "@/ui";
import { GuardianAddress } from "./GuardianAddress";
import { RegistrationDetailsCard } from "./RegistrationDetailsCard";
import { registrationApi } from "./registrationApi";
import { useRegistration, useRegistrationsFailure } from "./useRegistrationQueries";
import { VIEW } from "./wording";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  guardian: { gap: t.space.xs },
}));

const ERRORS = { season_archived: VIEW.archived } as const;

/** A 409 that carried no body: who is unknown, so the banner says "Another admin changed this a moment ago." */
const unknownConflict = (): Pick<EditConflict, "changedBy" | "changedAt"> => ({
  changedBy: null,
  changedAt: new Date().toISOString(),
});

/**
 * One registration as the org sees it (O3; US2-3..5, US3-3, FR-012..FR-014, FR-017): the child's name, birth date and age on the
 * as-of date, the grade "from the guardian", the division (with "Outside range" and what is recommended, or "The guardian asked
 * <org> to choose."), each current guardian's name, phone and email, who registered and when. Nothing else of the child or
 * the guardians. Place or move to a division of the season (version-checked: a conflict shows who changed it first and the
 * current state), and Remove (asks first; the view is replaced by Registrations, focus on the group it was in).
 * `410`: the registration has ended, so back to the list; `404`: the permission is gone (`useRegistrationsFailure`).
 */
export function RegistrationView({
  orgId,
  seasonId,
  registrationId,
  fromTeam = false,
}: {
  orgId: string;
  seasonId: string;
  registrationId: string;
  /** Opened from a team page's player row (010): Remove goes back to that page, which Registrations is not under. */
  fromTeam?: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useRegistration(orgId, seasonId, registrationId);
  const r = query.data;
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, r !== undefined);
  const gone = isApiError(query.error, "gone");
  useEffect(() => {
    if (!gone) return;
    announce(VIEW.gone);
    void queryClient.invalidateQueries({
      queryKey: queryKeys.seasonRegistrations(orgId, seasonId),
    });
    router.back();
  }, [gone, queryClient, orgId, seasonId, router]);

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Registration" }} />
      {query.isError && !gone ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {r ? (
        <Body
          orgId={orgId}
          seasonId={seasonId}
          registration={r}
          headingRef={headingRef}
          fromTeam={fromTeam}
        />
      ) : null}
    </Screen>
  );
}

function Body({
  orgId,
  seasonId,
  registration: r,
  headingRef,
  fromTeam,
}: {
  orgId: string;
  seasonId: string;
  registration: RegistrationDetail;
  headingRef: React.RefObject<ComponentRef<typeof Text> | null>;
  fromTeam: boolean;
}) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  const [picked, setPicked] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [conflict, setConflict] = useState<Pick<EditConflict, "changedBy" | "changedAt"> | null>(
    null,
  );
  const [divisionGone, setDivisionGone] = useState(false);
  const key = queryKeys.registration(orgId, seasonId, r.id);
  const refreshList = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.seasonRegistrations(orgId, seasonId),
        exact: true,
      }),
      queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, seasonId), exact: true }),
    ]);

  // 050: what each division holds, to ask before going over its limit.
  const season = useQuery({
    queryKey: queryKeys.season(orgId, seasonId),
    queryFn: () => seasonsApi.season(orgId, seasonId),
    enabled: r.can.place,
    retry: retryTransient,
  });
  const place = useMutation({
    mutationFn: ({ divisionId, overLimit }: { divisionId: string; overLimit: boolean }) =>
      registrationApi.place(orgId, seasonId, r.id, {
        expectedVersion: r.version,
        divisionId,
        ...(overLimit ? { overLimit } : null),
      }),
    onMutate: () => {
      setConflict(null);
      setDivisionGone(false);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(key, updated);
      setPicked(null);
      await refreshList();
    },
    onError: (error, sent) => {
      if (isApiError(error, "division_full")) {
        const name = r.divisions.find((d) => d.id === sent.divisionId)?.name ?? "";
        void overLimit.refused(sent.divisionId, name);
      } else if (isApiError(error, "edit_conflict")) {
        setConflict(error.conflict ?? unknownConflict());
        void queryClient.invalidateQueries({ queryKey: key });
      } else if (isApiError(error, "gone") && error.fields?.divisionId) {
        setDivisionGone(true);
        void queryClient.invalidateQueries({ queryKey: key });
      } else if (isApiError(error, "gone")) {
        void queryClient.invalidateQueries({ queryKey: key });
      } else if (isApiError(error, "season_archived")) {
        void queryClient.invalidateQueries({ queryKey: key });
      } else onFailure(error);
    },
  });

  const overLimit = useOverLimitPlace({
    orgId,
    seasonId,
    season: season.data,
    save: (divisionId, over) => place.mutate({ divisionId, overLimit: over }),
  });

  const remove = useMutation({
    mutationFn: () => registrationApi.remove(orgId, seasonId, r.id, r.version),
    onMutate: () => setConflict(null),
    onSuccess: () => {
      setAsking(false);
      // The list refetches (the removed row is gone), then focuses the group this registration was in. This view's own query is
      // left alone: refetching it would answer 410 and send the view back a second time.
      void refreshList();
      if (fromTeam) {
        // The team page is directly under this view and Registrations is not in the stack: `back()`, with the row already gone
        // from the roster so focus lands on the Roster heading.
        if (r.division) {
          const rosterKey = queryKeys.divisionRoster(orgId, seasonId, r.division.id);
          queryClient.setQueryData<DivisionRoster>(rosterKey, (old) =>
            old
              ? {
                  ...old,
                  players: old.players.filter((p) => p.registrationId !== r.id),
                  teams: old.teams.map((t) =>
                    t.id === r.team?.id ? { ...t, playerCount: Math.max(0, t.playerCount - 1) } : t,
                  ),
                  noTeamCount: r.team ? old.noTeamCount : Math.max(0, old.noTeamCount - 1),
                }
              : old,
          );
          void queryClient.invalidateQueries({ queryKey: rosterKey, exact: true });
        }
        router.back();
        return;
      }
      router.dismissTo({
        pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations",
        params: { orgId, seasonId, focusGroup: r.division?.id ?? "none" },
      });
    },
    onError: (error) => {
      setAsking(false);
      if (isApiError(error, "edit_conflict")) {
        setConflict(error.conflict ?? unknownConflict());
        void queryClient.invalidateQueries({ queryKey: key });
      } else if (isApiError(error, "gone")) {
        void queryClient.invalidateQueries({ queryKey: key });
      } else onFailure(error);
    },
  });

  const child = r.child;
  const name = `${child.firstName} ${child.lastName}`;
  const recommended = r.recommended.map((d) => d.name);
  const currentId = r.division?.id ?? null;
  const target = picked ?? null;
  const canPlace = target !== null && target !== currentId;
  const showPlaceError =
    place.error &&
    !isApiError(place.error, "edit_conflict") &&
    !isApiError(place.error, "gone") &&
    !isApiError(place.error, "division_full")
      ? place.error
      : null;
  const listed = new Set(r.guardians.map((g) => g.id));
  const formerGuardians = [
    ...new Map(
      (r.details?.hiddenFrom ?? [])
        .filter((h) => !listed.has(h.guardianId))
        .map((h) => [h.guardianId, h]),
    ).values(),
  ];
  const showRemoveError =
    remove.error && !isApiError(remove.error, "edit_conflict") && !isApiError(remove.error, "gone")
      ? remove.error
      : null;
  return (
    <>
      <Heading ref={headingRef} testID="registration-child-heading">
        {name}
      </Heading>
      {conflict ? <ConflictBanner testID="registration-conflict" conflict={conflict} /> : null}
      <Card>
        <Text testID="registration-born">
          {VIEW.born(child.dateOfBirth, child.ageOnAsOf, r.season.ageAsOf)}
        </Text>
        <Text testID="registration-grade">{VIEW.grade(r.grade)}</Text>
        <View style={styles.section}>
          {r.division ? (
            <Text testID="registration-division">
              {r.outsideRange
                ? VIEW.divisionOutside(r.division.name, recommended)
                : VIEW.division(r.division.name)}
            </Text>
          ) : (
            <>
              <Text testID="registration-division">{VIEW.asked(r.orgName)}</Text>
              <Text testID="registration-recommended">
                {recommended.length > 0 ? VIEW.recommended(recommended) : VIEW.noFit(r.grade)}
              </Text>
            </>
          )}
        </View>
      </Card>
      <View style={styles.section}>
        <Heading level="heading">{VIEW.guardians}</Heading>
        {r.guardians.map((g) => (
          <View key={g.id} style={styles.guardian}>
            <View
              testID="registration-guardian"
              accessible
              accessibilityLabel={[
                `${g.firstName} ${g.lastName}`,
                formatPhoneForInput(g.phone),
                g.email,
              ]
                .filter(Boolean)
                .join(", ")}
              style={styles.guardian}
            >
              <Text importantForAccessibility="no">{`${g.firstName} ${g.lastName}`}</Text>
              <Text tone="muted" importantForAccessibility="no">
                {formatPhoneForInput(g.phone)}
              </Text>
              {g.email ? (
                <Text tone="muted" importantForAccessibility="no">
                  {g.email}
                </Text>
              ) : null}
            </View>
            <GuardianAddress
              orgId={orgId}
              seasonId={seasonId}
              registration={r}
              guardianId={g.id}
              guardianName={`${g.firstName} ${g.lastName}`}
            />
          </View>
        ))}
        {/* A restriction outlives the guardianship: someone no longer listed above is still marked. */}
        {formerGuardians.map((h) => (
          <View key={h.guardianId} style={styles.guardian}>
            <Text>{h.guardianName}</Text>
            <GuardianAddress
              orgId={orgId}
              seasonId={seasonId}
              registration={r}
              guardianId={h.guardianId}
              guardianName={h.guardianName}
            />
          </View>
        ))}
      </View>
      <RegistrationDetailsCard key={r.id} orgId={orgId} seasonId={seasonId} registration={r} />
      {/* 049: also after the details have closed, 30 days past the season. */}
      {r.can.seeWaivers ? (
        <Row
          title={SIGNED.row}
          testID="registration-waivers"
          onPress={() =>
            router.push({
              pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/waivers/[registrationId]",
              params: { orgId, seasonId, registrationId: r.id },
            })
          }
        />
      ) : null}
      <Text tone="muted" testID="registration-registered-by">
        {VIEW.registeredBy(r.registeredBy.name, r.registeredBy.isMe, r.registeredAt)}
      </Text>
      {r.can.place ? (
        <View style={styles.section}>
          <Heading level="heading">{VIEW.pickerLabel}</Heading>
          <RadioGroup label={VIEW.pickerLabel} testID="registration-picker">
            {r.divisions.map((d) => (
              <RadioOption
                key={d.id}
                testID={`registration-pick-${d.id}`}
                label={d.name}
                selected={(picked ?? currentId) === d.id}
                onPress={() => setPicked(d.id)}
              />
            ))}
          </RadioGroup>
          {divisionGone ? (
            <Text tone="danger" accessibilityRole="alert" testID="registration-division-gone">
              {VIEW.divisionGone}
            </Text>
          ) : null}
          <ActionError error={showPlaceError} testID="registration-place-error" byCode={ERRORS} />
          <Button
            label={r.division ? VIEW.move : VIEW.place}
            testID="registration-place"
            disabled={!canPlace}
            loading={place.isPending}
            onPress={() =>
              target &&
              overLimit.place(target, r.divisions.find((d) => d.id === target)?.name ?? "")
            }
          />
        </View>
      ) : null}
      <TeamChoiceCard orgId={orgId} seasonId={seasonId} registration={r} />
      {r.can.remove ? (
        <>
          <ActionError error={showRemoveError} testID="registration-remove-error" byCode={ERRORS} />
          <Button
            variant="danger"
            label={VIEW.remove}
            testID="registration-remove"
            onPress={() => setAsking(true)}
          />
        </>
      ) : null}
      <OverLimitDialog
        full={overLimit.full}
        action="place"
        over={overLimit.over}
        onConfirm={overLimit.confirm}
        onCancel={overLimit.cancel}
      />
      <ConfirmDialog
        visible={asking}
        testIDPrefix="registration-remove"
        title={VIEW.removeConfirm.title(child.firstName, r.season.name)}
        message={VIEW.removeConfirm.message}
        confirmLabel={VIEW.removeConfirm.confirm}
        cancelLabel="Cancel"
        destructive
        onConfirm={() => remove.mutate()}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
