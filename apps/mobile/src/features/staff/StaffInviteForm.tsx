import type { AdminInviteCreateRequest, RoleDefinition, SeasonDetail, Team } from "@sm/contracts";
import { compareDivisions } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { ActionError, LoadError } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { useSeason, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { Button, Heading, RadioGroup, RadioOption, Screen, Text, TextField } from "@/ui";
import { CONTACT_KIND_CHOICES, type ContactKind, parseContact } from "./inviteContact";
import { clearInviteDraft, getInviteDraft, saveInviteDraft } from "./inviteDraft";
import { shareInviteMessage } from "./shareInvite";
import { postStaffNotice } from "./staffNotice";
import { postTeamNotice } from "./teamNotice";
import { useRoles } from "./useRoles";
import { useStaffCache, useStaffPage } from "./useStaff";
import { DISCARD_INVITE, INVITE_STEP2, NOTICE, STAFF, STAFF_ERRORS, STAFF_LIMITS } from "./wording";

type Position = "head" | "assistant";

type Held = { name: string; invited: boolean };

/** The people and open invites of `team` in `role` (the role key comes from the route, never from a literal). */
function inRole(team: Team, role: RoleDefinition) {
  return (team.staff ?? []).filter((e) => e.roleKey === role.key);
}

function nameOf(e: ReturnType<typeof inRole>[number]): string {
  return e.kind === "member" ? `${e.firstName} ${e.lastName}` : e.inviteeName;
}

/** Who holds the head place of `team` in `role` now (a person, or an open invite), if anyone. */
function headHolder(team: Team, role: RoleDefinition): Held | null {
  const e = inRole(team, role).find((x) => x.position === "head");
  return e ? { name: nameOf(e), invited: e.kind === "invite" } : null;
}

const isFull = (team: Team, role: RoleDefinition): boolean =>
  inRole(team, role).length >= STAFF_LIMITS.maxPerTeam;

/** The team's current staff in this role, or "No coach". */
function teamCaption(team: Team, role: RoleDefinition): string {
  if (isFull(team, role)) return INVITE_STEP2.teamFull(STAFF_LIMITS.maxPerTeam, role.pluralLabel);
  const entries = inRole(team, role);
  if (entries.length === 0) return STAFF.noStaff(role.label);
  return entries
    .map((e) => (e.kind === "invite" ? `${nameOf(e)} (${STAFF.invitePending})` : nameOf(e)))
    .join(", ");
}

/**
 * Invite staff, step 2 for a team-scoped role (`staff/invite/[roleKey]`; US1-2..5, FR-011, FR-013, FR-022, SC-005).
 * Everything a role says comes from its definition. Opens on the Staff page's season, or on one team (`teamId`, from a
 * team page: step 1 is skipped, no season or team choice). Creating sends the form's client id with every attempt, so a
 * retry after a lost response is a replay: the app reshares and carries on (SI-10). Leaves with `dismissTo` the opener.
 */
export function StaffInviteForm() {
  const orgId = useStringParam("orgId");
  const roleKey = useStringParam("roleKey");
  const { query, roleOf } = useRoles();
  const role = roleOf(roleKey);

  if (!role) {
    return (
      <Screen scroll>
        <Stack.Screen options={{ title: INVITE_STEP2.unknownRoleTitle }} />
        {query.isError ? (
          <LoadError error={query.error} onRetry={() => void query.refetch()} />
        ) : query.isSuccess ? (
          <Text testID="staff-invite-error">{INVITE_STEP2.retired("That role")}</Text>
        ) : null}
      </Screen>
    );
  }
  return <Form key={role.key} orgId={orgId} role={role} />;
}

function Form({ orgId, role }: { orgId: string; role: RoleDefinition }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const origin = useStringParam("origin");
  const presetTeamId = useStringParam("teamId");
  const paramSeasonId = useStringParam("seasonId");
  const onFailure = useAdminFailure(orgId);
  const staffCache = useStaffCache(orgId);

  const preset = presetTeamId !== "";
  // From step 1 (no preset team) what was typed lives above this screen, so Back to step 1 and Next again keeps it.
  const [draft] = useState(() => {
    const d = preset ? undefined : getInviteDraft(orgId);
    return d?.roleKey === role.key ? d : undefined;
  });
  const [inviteId] = useState(() => draft?.inviteId ?? randomUUID());
  const [seasonId, setSeasonId] = useState(draft?.seasonId || paramSeasonId);
  const [teamId, setTeamId] = useState(draft?.teamId || presetTeamId);
  const [position, setPosition] = useState<Position | null>(draft?.position ?? null);
  const [name, setName] = useState(draft?.name ?? "");
  const [kind, setKind] = useState<ContactKind>(draft?.kind ?? "email");
  const [contact, setContact] = useState(draft?.contact ?? "");
  const [errors, setErrors] = useState<{
    name?: string | undefined;
    contact?: string | undefined;
    team?: string | undefined;
    position?: string | undefined;
  }>({});
  const nameRef = useRef<ComponentRef<typeof TextField>>(null);

  const page = useStaffPage(orgId, paramSeasonId || undefined);
  const season = useSeason(orgId, seasonId);
  const seasonFailure = useSeasonFailure(orgId, seasonId);

  useEffect(() => {
    if (!preset) {
      saveInviteDraft(orgId, {
        roleKey: role.key,
        inviteId,
        name,
        kind,
        contact,
        seasonId,
        teamId,
        position,
      });
    }
  }, [preset, orgId, role.key, inviteId, name, kind, contact, seasonId, teamId, position]);

  // With step 1 under this screen Back keeps the draft and asks nothing; with the picker or a team page under it
  // (a preset team) there is no step 1 to keep it for, so leaving asks. Cancel always asks when something was typed.
  const typed = name !== "" || contact !== "";
  const {
    dialog: discard,
    markSaved,
    ask,
  } = useDiscardGuard(preset && typed, {
    copy: DISCARD_INVITE,
    discardOnTabTap: true,
  });
  useFocusWhenReady(nameRef, true, { keyboard: true });

  const positions = role.positions;
  const teams = (s: SeasonDetail | undefined) =>
    (s?.divisions ?? [])
      .slice()
      .sort(compareDivisions)
      .map((d) => ({ division: d, teams: d.teams.filter((t) => t.archived === null) }))
      .filter((g) => g.teams.length > 0);
  const groups = teams(season.data).map((g) => ({
    ...g,
    teams: preset ? g.teams.filter((t) => t.id === presetTeamId) : g.teams,
  }));
  const chosenTeam = groups.flatMap((g) => g.teams).find((t) => t.id === teamId);
  const taken = chosenTeam && positions ? headHolder(chosenTeam, role) : null;
  // A head place that filled while the form was open can't stay chosen.
  const chosenPosition: Position | null = position === "head" && taken ? null : position;
  // The opener really in the stack: the team page when the flow started there, else the Staff page.
  const toTeamPage = origin === "team" || (origin === "" && preset);
  const opener = toTeamPage
    ? ({
        pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]",
        params: {
          orgId,
          seasonId,
          divisionId: chosenTeam?.divisionId ?? "",
          teamId: presetTeamId,
        },
      } as const)
    : ({ pathname: "/(tabs)/admin/[orgId]/staff", params: { orgId } } as const);

  const create = useMutation({
    mutationFn: async (body: AdminInviteCreateRequest) => {
      const res = await adminApi.createInvite(orgId, body);
      // A replay (the first answer was lost) carries no link: ask for a fresh one (SI-10).
      const message =
        !res.replayed && res.shareMessage !== null
          ? res.shareMessage
          : (await adminApi.reshareInvite(res.invite.inviteId)).shareMessage;
      return message;
    },
    onSuccess: async (message, body) => {
      await shareInviteMessage(message);
      void staffCache.inviteChanged(seasonId);
      if (toTeamPage && body.teamId) postTeamNotice(body.teamId, NOTICE.invited(body.inviteeName));
      else postStaffNotice(orgId, NOTICE.invited(body.inviteeName));
      markSaved();
      clearInviteDraft(orgId);
      router.dismissTo(opener);
    },
    onError: (error) => {
      const refetchSeason = () =>
        queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, seasonId) });
      if (isApiError(error, "gone")) {
        if (error.fields?.teamId) {
          setTeamId("");
          void refetchSeason();
        } else seasonFailure(error);
      } else if (isApiError(error, "position_taken") || isApiError(error, "team_staff_limit")) {
        void refetchSeason();
      } else if (isApiError(error, "role_retired")) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.roles });
      } else onFailure(error);
    },
  });

  const submit = () => {
    const found: typeof errors = {};
    if (name.trim() === "") found.name = INVITE_STEP2.needName;
    const parsed = parseContact(kind, contact);
    if (!parsed.ok) found.contact = parsed.message;
    if (!chosenTeam) found.team = INVITE_STEP2.needTeam;
    if (positions && chosenPosition === null) found.position = INVITE_STEP2.needPosition;
    setErrors(found);
    if (!parsed.ok || !chosenTeam || Object.keys(found).length > 0) return;
    create.mutate({
      id: inviteId,
      inviteeName: name.trim(),
      contact: parsed.contact,
      roleKey: role.key,
      teamId: chosenTeam.id,
      ...(positions && chosenPosition ? { position: chosenPosition } : {}),
    });
  };

  const changed = () => create.reset();
  const leave = () => {
    clearInviteDraft(orgId);
    markSaved();
    router.dismissTo(opener);
  };
  const cancel = () => (typed ? ask(leave) : leave());
  const seasons = page.data?.seasons ?? [];

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: INVITE_STEP2.title(role.label) }} />
      <Heading>{INVITE_STEP2.title(role.label)}</Heading>
      <TextField
        ref={nameRef}
        testID="staff-invite-name"
        label={INVITE_STEP2.name}
        value={name}
        onChangeText={(t) => {
          setName(t);
          setErrors((e) => ({ ...e, name: undefined }));
        }}
        error={errors.name}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="next"
      />
      <RadioGroup label={INVITE_STEP2.contactFor}>
        {CONTACT_KIND_CHOICES.map((c) => (
          <RadioOption
            key={c.value}
            testID={c.testID}
            label={c.label}
            selected={c.value === kind}
            onPress={() => {
              setKind(c.value);
              setErrors((e) => ({ ...e, contact: undefined }));
            }}
          />
        ))}
      </RadioGroup>
      <TextField
        testID="admin-invite-contact"
        label={INVITE_STEP2.contactLabel(kind)}
        hint={INVITE_STEP2.contactHint}
        value={contact}
        onChangeText={(t) => {
          setContact(t);
          setErrors((e) => ({ ...e, contact: undefined }));
        }}
        error={errors.contact}
        keyboardType={kind === "email" ? "email-address" : "phone-pad"}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
      />

      {!preset && seasons.length > 0 ? (
        <RadioGroup label={INVITE_STEP2.season}>
          {seasons.map((s) => (
            <RadioOption
              key={s.id}
              testID="staff-invite-season-option"
              label={s.name}
              selected={s.id === seasonId}
              onPress={() => {
                setSeasonId(s.id);
                setTeamId("");
                setPosition(null);
                changed();
              }}
            />
          ))}
        </RadioGroup>
      ) : null}

      {season.isError ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      <Heading level="heading">{INVITE_STEP2.team}</Heading>
      {season.isSuccess && groups.length === 0 ? (
        <Text tone="muted">{INVITE_STEP2.noTeams}</Text>
      ) : null}
      <View testID="staff-invite-team-choice">
        {groups.map(({ division, teams: list }) => (
          <RadioGroup key={division.id} label={`${INVITE_STEP2.team}, ${division.name}`}>
            <Text variant="caption" tone="muted">
              {division.name}
            </Text>
            {list.map((t) => {
              const full = isFull(t, role);
              return (
                <RadioOption
                  key={t.id}
                  testID="staff-invite-team-option"
                  label={t.name}
                  caption={teamCaption(t, role)}
                  disabled={full}
                  selected={t.id === teamId}
                  onPress={() => {
                    setTeamId(t.id);
                    setErrors((e) => ({ ...e, team: undefined }));
                    changed();
                  }}
                />
              );
            })}
          </RadioGroup>
        ))}
      </View>
      {errors.team ? <Text tone="danger">{errors.team}</Text> : null}

      {positions ? (
        <>
          <RadioGroup label={INVITE_STEP2.as}>
            <RadioOption
              testID="staff-invite-position-head"
              label={positions.head}
              disabled={taken !== null}
              selected={chosenPosition === "head"}
              onPress={() => {
                setPosition("head");
                setErrors((e) => ({ ...e, position: undefined }));
                changed();
              }}
            />
            <RadioOption
              testID="staff-invite-position-assistant"
              label={positions.assistant}
              selected={chosenPosition === "assistant"}
              onPress={() => {
                setPosition("assistant");
                setErrors((e) => ({ ...e, position: undefined }));
                changed();
              }}
            />
          </RadioGroup>
          {taken ? (
            <Text tone="muted" testID="staff-invite-position-reason">
              {taken.invited
                ? INVITE_STEP2.headInvited(taken.name, positions.head)
                : INVITE_STEP2.headTaken(taken.name, positions.head)}
            </Text>
          ) : null}
          {errors.position ? <Text tone="danger">{errors.position}</Text> : null}
        </>
      ) : null}

      {create.error ? (
        <View testID="staff-invite-error">
          <ActionError
            error={create.error}
            testID="staff-invite-error-text"
            byCode={{
              role_retired: INVITE_STEP2.retired(role.label),
              staff_limit: INVITE_STEP2.staffLimit,
              team_staff_limit: STAFF_ERRORS.teamStaffLimit,
              position_taken: STAFF_ERRORS.positionTaken,
              gone: INVITE_STEP2.teamGone,
            }}
            onRetry={submit}
          />
        </View>
      ) : null}
      <Button
        label={INVITE_STEP2.create}
        testID="staff-invite-submit"
        loading={create.isPending}
        onPress={submit}
      />
      <Button
        variant="secondary"
        label={INVITE_STEP2.cancel}
        testID="staff-invite-cancel"
        onPress={cancel}
      />
      {discard}
    </Screen>
  );
}
