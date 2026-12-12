import type { AdminInviteLookupResponse, MeResponse } from "@sm/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { clearPendingInvite } from "@/auth/pendingInvite";
import { ADULT_KEYS, getAdultSecure } from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";
import { adminApi } from "@/features/admin/adminApi";
import { StaffNotificationsPrompt } from "@/features/coach/StaffNotificationsPrompt";
import { coversSchedule } from "@/features/coach/TeamsGate";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { ACCEPT, ACCEPT_LEAGUE, type RoleFacts, teamPlace } from "@/features/staff/wording";
import { isPushAvailable } from "@/push/registration";
import { Button, Heading, IconButton, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  close: { flexDirection: "row" as const, justifyContent: "flex-end" as const },
  actions: { gap: t.space.sm },
}));

type Valid = Extract<AdminInviteLookupResponse, { state: "valid" }>;
type Closed = "invalid" | "already" | "already_league" | "own" | "already_on_team";
type ValidLeague = Extract<AdminInviteLookupResponse, { state: "valid_league" }>;
type Outcome = Closed | "waiting" | "alerts";
const CLOSED: Record<Closed, { testID: string; title: string; body: string }> = {
  invalid: {
    testID: "admin-accept-invalid",
    title: "This invite is no longer valid",
    body: "It may have been used, cancelled or expired. Ask the person who invited you for a new link.",
  },
  already: {
    testID: "admin-accept-sentence",
    title: "You’re already an admin of this organization",
    body: "Nothing changed. You can find it under Manage.",
  },
  already_league: {
    testID: "admin-accept-sentence",
    title: ACCEPT_LEAGUE.alreadyTitle,
    body: ACCEPT_LEAGUE.alreadyBody,
  },
  own: {
    testID: "admin-accept-own",
    title: "This is your own invite",
    body: "Send the link to the person you invited. They open it on their own phone.",
  },
  // The title names the team when the invite said which (`teamName`); the lookup alone doesn't.
  already_on_team: {
    testID: "admin-accept-already-on-team",
    title: ACCEPT.alreadyOnTeam("this team"),
    body: ACCEPT.alreadyOnTeamBody,
  },
};

/**
 * Where a closed or declined admin invite goes (015, FR-002): Manage when the tab shows for this adult (an admin or a coach), else
 * Home. `me` is read from the cache, or fetched when it isn't there.
 */
function useLand(): () => Promise<void> {
  const router = useRouter();
  const queryClient = useQueryClient();
  return async () => {
    const me =
      queryClient.getQueryData<MeResponse>(queryKeys.me) ??
      (await queryClient.fetchQuery({ queryKey: queryKeys.me, queryFn: api.me }).catch(() => null));
    const manage = me !== null && me.admin.orgCount + me.admin.leagueCount + me.teams.count > 0;
    router.replace(manage ? "/(tabs)/admin" : "/(tabs)/home");
  };
}

function ClosedView({
  kind,
  teamName,
  heldRoleLabel,
  onClose,
}: {
  kind: Closed;
  teamName?: string | undefined;
  /** The label of the role already held, when the lookup or the invite says which (US1-7). */
  heldRoleLabel?: string | undefined;
  onClose: () => void;
}) {
  const ref = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(ref, true);
  const { testID, title, body } = CLOSED[kind];
  return (
    <>
      <Heading ref={ref} testID={testID}>
        {kind === "already_on_team" && teamName
          ? ACCEPT.alreadyOnTeam(teamName)
          : kind === "already" && heldRoleLabel
            ? ACCEPT.alreadyHeld(heldRoleLabel)
            : title}
      </Heading>
      <Text tone="muted">{body}</Text>
      <Button label="Close" testID="admin-accept-close" onPress={onClose} />
    </>
  );
}

function WaitingView({ role, onClose }: { role: RoleFacts | null; onClose: () => void }) {
  const ref = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(ref, true);
  return (
    <>
      <Heading ref={ref} testID="admin-accept-waiting">
        {ACCEPT.waitingTitle}
      </Heading>
      <Text tone="muted">{ACCEPT.waitingBody(role)}</Text>
      <Button label="Done" testID="admin-accept-close" onPress={onClose} />
    </>
  );
}

/**
 * D19: the staff-alerts ask comes right after Accept, before the waiting state, for a non-admin role, when this phone can
 * receive push and this adult hasn't answered it yet (here or on the Teams tab).
 */
async function asksForAlerts(invite: Valid): Promise<boolean> {
  if (invite.role.isAdmin || !isPushAvailable()) return false;
  const adult = await currentAdultId();
  if (!adult) return false;
  const version = await getAdultSecure(ADULT_KEYS.staffPushPromptVersion, adult);
  // A team role asks unless the last answer was to a wording that covers schedule alerts (011, same rule as the Teams tab).
  // An org-wide role says nothing about teams, so any earlier answer ends its asking.
  if (invite.role.scope !== "org") return !coversSchedule(version);
  return (
    version === null && (await getAdultSecure(ADULT_KEYS.staffPushPromptAnswered, adult)) !== "true"
  );
}

/** An org-wide role's ask says nothing about teams (007 R8); a team role keeps 006's. */
const alertsVariant = (invite: Valid): "invite" | "invite_org" =>
  invite.role.scope === "org" ? "invite_org" : "invite";

/** Who invited you, to be an admin of what (FR-015), then Accept or Decline. */
function InvitationView({
  invite,
  token,
  onClose,
  onOutcome,
  onAdmin,
}: {
  invite: Valid;
  token: string;
  onClose: () => void;
  onOutcome: (o: Outcome) => void;
  onAdmin: () => Promise<void>;
}) {
  const styles = useStyles();
  const land = useLand();
  const ref = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(ref, true);

  const onError = (error: unknown) => {
    if (isApiError(error, "invite_invalid")) onOutcome("invalid");
    else if (isApiError(error, "cannot_accept_own_invite")) onOutcome("own");
  };
  const accept = useMutation({
    mutationFn: () => adminApi.acceptInvite(token),
    onSuccess: async (res) => {
      if (res.state === "admin") await onAdmin();
      else if (res.state === "already_admin") onOutcome("already");
      else if (res.state === "already_on_team") onOutcome("already_on_team");
      else onOutcome((await asksForAlerts(invite)) ? "alerts" : "waiting");
    },
    onError,
  });
  const decline = useMutation({
    mutationFn: () => adminApi.declineInvite(token),
    onSuccess: () => void land(),
    onError,
  });
  const busy = accept.isPending || decline.isPending;
  const who = invite.inviter.kind === "operator" ? "The Sports app team" : invite.inviter.firstName;
  // A standalone org (008) has no league to name.
  const orgWithLeague = invite.leagueName
    ? `${invite.orgName} (${invite.leagueName})`
    : invite.orgName;
  const sentence = invite.role.isAdmin
    ? `${who} invited you to be an admin of ${orgWithLeague}.`
    : `${who} invited you to join ${orgWithLeague}.`;
  const team = invite.team;
  // An org-wide role that isn't the admin role (007): its description is on the role line.
  const orgWide = !invite.role.isAdmin && invite.role.scope === "org";
  // "Coach: head coach of 3rd–4th White (Fall 2027)"; a role with no position reads "a team manager on 3rd–4th White".
  const roleLine = team
    ? ACCEPT.roleLine(
        invite.role.label,
        team.positionLabel
          ? `${team.positionLabel.toLowerCase()} of ${team.name}`
          : teamPlace(invite.role.label.toLowerCase(), null, team.name),
        team.seasonName,
      )
    : orgWide
      ? ACCEPT.roleLineOrg(invite.role.label, invite.role.description)
      : invite.role.label;
  const confirmFirst = "An admin of the organization confirms it’s you first.";

  return (
    <>
      <View style={styles.close}>
        <IconButton icon="close" label="Close" testID="admin-accept-close" onPress={onClose} />
      </View>
      <Heading ref={ref} testID="admin-accept-sentence">
        {sentence}
      </Heading>
      {invite.role.isAdmin ? null : <Text testID="admin-accept-role-line">{roleLine}</Text>}
      <Text tone="muted" testID="admin-accept-mfa-line">
        {invite.role.needsMfa && orgWide
          ? ACCEPT.orgWideSecondStep
          : invite.role.needsMfa
            ? invite.needsConfirmation
              ? `${confirmFirst} Then you set up a second sign-in step, with Face ID or an authenticator app, before you see anything.`
              : "You set up a second sign-in step next, with Face ID or an authenticator app, before you see anything."
            : invite.needsConfirmation
              ? `${confirmFirst} ${ACCEPT.noSecondStep}`
              : ACCEPT.noSecondStep}
      </Text>
      <View style={styles.actions}>
        <Button
          label="Accept"
          testID="admin-accept-button"
          loading={accept.isPending}
          disabled={busy}
          onPress={() => accept.mutate()}
        />
        <Button
          variant="secondary"
          label="Decline"
          testID="admin-decline-button"
          disabled={busy}
          onPress={() => decline.mutate()}
        />
      </View>
      <ActionError
        error={accept.error}
        testID="admin-accept-error"
        onRetry={() => accept.mutate()}
      />
      <ActionError
        error={decline.error}
        testID="admin-accept-error"
        onRetry={() => decline.mutate()}
      />
    </>
  );
}

/**
 * A league admin invite (008b FR-005): who invited you to be what of which league, the role, the second-step line, then
 * Accept or Decline. An operator invite has no confirmation: Accept makes the caller a league admin and opens the
 * Admin tab, whose gate sets up the second step; no staff-alerts ask (a league-only admin gets no notices, FR-014).
 */
function LeagueInvitationView({
  invite,
  token,
  onClose,
  onOutcome,
  onAdmin,
}: {
  invite: ValidLeague;
  token: string;
  onClose: () => void;
  onOutcome: (o: Outcome) => void;
  onAdmin: () => Promise<void>;
}) {
  const styles = useStyles();
  const land = useLand();
  const ref = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(ref, true);
  const onError = (error: unknown) => {
    if (isApiError(error, "invite_invalid")) onOutcome("invalid");
    else if (isApiError(error, "cannot_accept_own_invite")) onOutcome("own");
  };
  const accept = useMutation({
    mutationFn: () => adminApi.acceptInvite(token),
    onSuccess: async (res) => {
      if (res.state === "admin") await onAdmin();
      else if (res.state === "already_league_admin") onOutcome("already_league");
      else onOutcome("invalid");
    },
    onError,
  });
  const decline = useMutation({
    mutationFn: () => adminApi.declineInvite(token),
    onSuccess: () => void land(),
    onError,
  });
  const busy = accept.isPending || decline.isPending;
  const who = invite.inviter.kind === "operator" ? "The Sports app team" : invite.inviter.firstName;
  return (
    <>
      <View style={styles.close}>
        <IconButton icon="close" label="Close" testID="admin-accept-close" onPress={onClose} />
      </View>
      <Heading ref={ref} testID="admin-accept-sentence">
        {ACCEPT_LEAGUE.sentence(who, invite.role.label, invite.leagueName)}
      </Heading>
      <Text testID="admin-accept-role-line">{invite.role.label}</Text>
      {invite.role.needsMfa ? (
        <Text tone="muted" testID="admin-accept-mfa-line">
          {ACCEPT_LEAGUE.secondStep}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button
          label="Accept"
          testID="admin-accept-button"
          loading={accept.isPending}
          disabled={busy}
          onPress={() => accept.mutate()}
        />
        <Button
          variant="secondary"
          label="Decline"
          testID="admin-decline-button"
          disabled={busy}
          onPress={() => decline.mutate()}
        />
      </View>
      <ActionError
        error={accept.error}
        testID="admin-accept-error"
        onRetry={() => accept.mutate()}
      />
      <ActionError
        error={decline.error}
        testID="admin-accept-error"
        onRetry={() => decline.mutate()}
      />
    </>
  );
}

/**
 * Accept admin invite (US1-1, US1-2, US2-2, US2-4, FR-014, FR-015). Opened from a link at
 * `/admin-invite/accept?t=<token>`. An operator invite makes the caller an admin at once and opens the Admin tab
 * (its MFA gate then walks them through setup); a co-admin invite waits for an admin's confirmation. Closing and
 * declining end on Kids. The token is read once and cleared from the route and the pending-invite store as
 * soon as the lookup has loaded.
 */
export default function AcceptAdminInvite() {
  const router = useRouter();
  const land = useLand();
  const queryClient = useQueryClient();
  const param = useStringParam("t");
  const [token] = useState(param);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const lookup = useQuery({
    queryKey: ["admin-invites", "lookup"] as const,
    queryFn: () => adminApi.lookupInvite(token),
    enabled: token !== "",
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: retryTransient,
  });

  const loaded = lookup.isSuccess;
  useEffect(() => {
    if (!loaded) return;
    void clearPendingInvite();
    router.setParams({ t: "" });
  }, [loaded, router]);

  const close = () => void land();
  /**
   * Admin at once. The Admin tab is hidden until `me` says there is an org, and nothing on this screen watches
   * `me`, so an invalidation alone refetches nothing and the navigation would land on a hidden tab (e2e
   * admin-us1-01). Fetch it now, let the tab bar draw the tab, then go.
   */
  const openAdmin = async () => {
    await queryClient.fetchQuery({ queryKey: queryKeys.me, queryFn: api.me, staleTime: 0 });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    router.dismissTo("/(tabs)/admin");
  };
  const data = lookup.data;

  // Already an admin (edge case): the API closes the invite when asked to accept it.
  const closeInvite = useMutation({ mutationFn: () => adminApi.acceptInvite(token) });
  const alreadyAdmin = data?.state === "already_admin" || data?.state === "already_league_admin";
  const closedRef = useRef(false);
  useEffect(() => {
    if (!alreadyAdmin || closedRef.current) return;
    closedRef.current = true;
    closeInvite.mutate();
  }, [alreadyAdmin, closeInvite]);

  const teamName = data?.state === "valid" ? data.team?.name : undefined;
  // "You're already a registrar of this organization": the invite's role, from the lookup (already held) or the preview.
  const heldRoleLabel =
    data?.state === "valid" || data?.state === "already_admin" ? data.role?.label : undefined;
  // What the invite is for, from its role's definition: the words on this screen follow it (`isAdmin`, `needsMfa`, `label`).
  const role: RoleFacts | null =
    data?.state === "valid"
      ? { label: data.role.label, isAdmin: data.role.isAdmin, needsMfa: data.role.needsMfa }
      : null;

  let body: ReactNode = null;
  if (token === "") body = <ClosedView kind="invalid" onClose={close} />;
  else if (lookup.isError) {
    body = <LoadError error={lookup.error} onRetry={() => void lookup.refetch()} />;
  } else if (outcome === "waiting") body = <WaitingView role={role} onClose={close} />;
  else if (outcome === "alerts") {
    return (
      <>
        <Stack.Screen options={{ title: "Invitation" }} />
        <StaffNotificationsPrompt
          variant={data?.state === "valid" ? alertsVariant(data) : "invite"}
          onDone={() => setOutcome("waiting")}
        />
      </>
    );
  } else if (outcome) {
    body = (
      <ClosedView
        kind={outcome}
        teamName={teamName}
        heldRoleLabel={heldRoleLabel}
        onClose={close}
      />
    );
  } else if (data?.state === "valid") {
    body = (
      <InvitationView
        invite={data}
        token={token}
        onClose={close}
        onOutcome={setOutcome}
        onAdmin={openAdmin}
      />
    );
  } else if (data?.state === "valid_league") {
    body = (
      <LeagueInvitationView
        invite={data}
        token={token}
        onClose={close}
        onOutcome={setOutcome}
        onAdmin={openAdmin}
      />
    );
  } else if (data) {
    const kind: Closed =
      data.state === "already_league_admin"
        ? "already_league"
        : data.state === "already_admin"
          ? "already"
          : data.state === "own_invite"
            ? "own"
            : data.state === "already_on_team"
              ? "already_on_team"
              : "invalid";
    body = <ClosedView kind={kind} heldRoleLabel={heldRoleLabel} onClose={close} />;
  }

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: ACCEPT.title(role) }} />
      {body}
    </Screen>
  );
}
