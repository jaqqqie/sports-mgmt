import type { StaffPerson, TeamPosition, TeamStaffEntry } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, AlertText, LoadError } from "@/features/common/errors";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import { findTeam, useTeamGone, useTeamVanished } from "@/features/teams/teamLookup";
import { Button, Heading, makeStyles, RadioGroup, RadioOption, Screen, Text } from "@/ui";
import { staffApi } from "./staffApi";
import { postTeamNotice } from "./teamNotice";
import { useRoles } from "./useRoles";
import { useStaffCache, useStaffPage } from "./useStaff";
import {
  INVITE_STEP2,
  NOTICE,
  PICKER,
  personTeamsLine,
  positionPhrase,
  STAFF_ERRORS,
  TEAM_PAGE,
  withArticle,
} from "./wording";

type Member = Extract<TeamStaffEntry, { kind: "member" }>;

const INVITE_ROUTE = "/(tabs)/admin/[orgId]/staff/invite/[roleKey]" as const;

const useStyles = makeStyles((t) => ({
  group: { gap: t.space.xs },
}));

const fullName = (p: { firstName: string; lastName: string }): string =>
  `${p.firstName} ${p.lastName}`;

/**
 * Add a coach (US2-1, US2-2, FR-017): the org's staff by name, admins included, each with what they hold this season
 * (`personTeamsLine`), after "Invite a new coach", which opens the invite form with this team preset (route only).
 * People already on this team are shown but can't be picked. Picking opens the position step ("As": head disabled
 * with the reason while taken; a role without positions goes straight to Add); Add sends a client id that stays the
 * same for retries of the same pick (ADR 0014), then `back()` with "Added Ray Dawson as head coach." on the team page.
 * Role and position words come from the role definition (FR-003). Focus: the title. `origin` is passed on to the invite
 * form so that Create invite link returns to the opener that is in the stack (Staff page or team page).
 */
export function StaffPicker({
  orgId,
  seasonId,
  divisionId,
  teamId,
  roleKey,
  origin,
}: {
  orgId: string;
  seasonId: string;
  divisionId: string;
  teamId: string;
  roleKey: string;
  /** Which page opened the picker: "staff" (the Staff page, By team) or "team" (the team page, the default). */
  origin?: string;
}) {
  const styles = useStyles();
  const router = useRouter();
  const season = useSeason(orgId, seasonId);
  const page = useStaffPage(orgId, seasonId);
  const { roles, roleOf } = useRoles();
  const cache = useStaffCache(orgId);
  const queryClient = useQueryClient();
  const team = season.data ? findTeam(season.data, teamId) : undefined;
  const role = roleOf(roleKey);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  const [picked, setPicked] = useState<{ person: StaffPerson; id: string } | null>(null);
  const [position, setPosition] = useState<TeamPosition | null>(null);
  const [taken, setTaken] = useState(false);
  const [goneNote, setGoneNote] = useState<string | null>(null);
  useFocusWhenReady(titleRef, role !== undefined);

  const goneTeam = useTeamGone(orgId, seasonId, divisionId);
  useTeamVanished({
    loaded: season.data !== undefined,
    present: team !== undefined,
    divisionStillThere: season.data?.divisions.some((d) => d.id === divisionId) ?? true,
    orgId,
    seasonId,
    divisionId,
  });

  const positions = role?.positions ?? null;
  const here = (team?.staff ?? []).filter((e) => e.roleKey === roleKey);
  const onTeam = new Set(
    here.filter((e): e is Member => e.kind === "member").map((e) => e.adultId),
  );
  const headEntry = here.find((e) => e.position === "head");
  const headName =
    headEntry === undefined
      ? null
      : headEntry.kind === "member"
        ? fullName(headEntry)
        : headEntry.inviteeName;
  const headReason =
    headEntry && positions && headName
      ? headEntry.kind === "member"
        ? INVITE_STEP2.headTaken(headName, positions.head)
        : INVITE_STEP2.headInvited(headName, positions.head)
      : taken
        ? STAFF_ERRORS.positionTaken
        : null;
  const headDisabled = headReason !== null;
  const chosen = headDisabled && position === "head" ? null : position;

  const people = [...(page.data?.people ?? [])].sort((a, b) =>
    fullName(a).localeCompare(fullName(b), undefined, { sensitivity: "base" }),
  );

  const pick = (person: StaffPerson) => {
    if (picked?.person.adultId === person.adultId) return;
    setPicked({ person, id: randomUUID() }); // a new person is a new request; retries of this pick reuse the id
    setPosition(null);
    setTaken(false);
    setGoneNote(null);
    add.reset();
  };

  const add = useMutation({
    mutationFn: () => {
      if (!picked) throw new Error("nobody picked");
      return staffApi.assign(orgId, seasonId, teamId, {
        id: picked.id,
        adultId: picked.person.adultId,
        roleKey,
        position: positions ? chosen : null,
      });
    },
    onSuccess: async (updated) => {
      await cache.changed(updated);
      const phrase = role ? positionPhrase(role, positions ? chosen : null) : "";
      const text = NOTICE.added(
        picked ? fullName(picked.person) : "",
        positions && chosen !== "head" ? withArticle(phrase) : phrase,
      );
      postTeamNotice(teamId, text);
      announce(text);
      router.back();
    },
    onError: (error) => {
      if (isApiError(error, "position_taken")) {
        setTaken(true);
        setPosition(null);
        if (error.editConflict) cache.conflicted(error.editConflict);
        else void queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, seasonId) });
        void cache.staleStaff();
      } else if (isApiError(error, "already_on_team")) {
        void cache.staleStaff();
      } else if (isApiError(error, "gone")) {
        if (error.fields?.adultId && picked) {
          const text = PICKER.gone(fullName(picked.person));
          setGoneNote(text);
          announce(text);
          setPicked(null);
          void cache.staleStaff();
        } else void goneTeam();
      }
    },
  });

  const raw = add.error;
  const handled =
    isApiError(raw, "position_taken") ||
    isApiError(raw, "already_on_team") ||
    isApiError(raw, "gone");
  const canAdd = picked !== null && (positions === null || chosen !== null);

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: role ? PICKER.title(role.label) : "" }} />
      {season.isError || page.isError ? (
        <LoadError
          error={season.error ?? page.error}
          onRetry={() => {
            void season.refetch();
            void page.refetch();
          }}
        />
      ) : null}
      {role && roles.length > 0 ? (
        <>
          <Heading ref={titleRef} testID="staff-picker-title">
            {PICKER.title(role.label)}
          </Heading>
          <Button
            label={TEAM_PAGE.inviteNew(role.label)}
            variant="secondary"
            testID="staff-picker-invite-new"
            onPress={() =>
              router.push({
                pathname: INVITE_ROUTE,
                params: {
                  orgId,
                  roleKey,
                  seasonId,
                  teamId,
                  // The invite flow returns to whichever page is really under the picker.
                  origin: origin === "staff" ? "staff" : "team",
                },
              })
            }
          />
          {goneNote ? <AlertText message={goneNote} testID="staff-picker-error" /> : null}
          {picked ? (
            <View style={styles.group} testID="staff-picker-step">
              <Heading level="heading">{fullName(picked.person)}</Heading>
              {positions ? (
                <RadioGroup label={PICKER.as}>
                  <RadioOption
                    label={positions.head}
                    selected={chosen === "head"}
                    disabled={headDisabled}
                    onPress={() => setPosition("head")}
                    testID="staff-picker-position-head"
                  />
                  {headReason ? (
                    <Text variant="caption" tone="muted" testID="staff-picker-position-reason">
                      {headReason}
                    </Text>
                  ) : null}
                  <RadioOption
                    label={positions.assistant}
                    selected={chosen === "assistant"}
                    onPress={() => setPosition("assistant")}
                    testID="staff-picker-position-assistant"
                  />
                </RadioGroup>
              ) : null}
              <ActionError
                error={handled ? null : raw}
                testID="staff-picker-error"
                byCode={{
                  team_staff_limit: STAFF_ERRORS.teamStaffLimit,
                  staff_limit: STAFF_ERRORS.staffLimit,
                  role_retired: STAFF_ERRORS.roleRetired,
                }}
                onRetry={() => add.mutate()}
              />
              <Button
                label={PICKER.add}
                testID="staff-picker-add"
                disabled={!canAdd}
                loading={add.isPending}
                onPress={() => add.mutate()}
              />
            </View>
          ) : null}
          <RadioGroup label={PICKER.title(role.label)}>
            {people.map((p) => {
              const already = onTeam.has(p.adultId);
              return (
                <RadioOption
                  key={p.adultId}
                  label={fullName(p)}
                  caption={already ? PICKER.already : personTeamsLine(p, roles)}
                  selected={picked?.person.adultId === p.adultId}
                  disabled={already}
                  onPress={() => pick(p)}
                  testID="staff-picker-row"
                />
              );
            })}
          </RadioGroup>
        </>
      ) : null}
    </Screen>
  );
}
