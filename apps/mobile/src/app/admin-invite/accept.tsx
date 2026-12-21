import type {
  AdminInviteAcceptResponse,
  AdminInviteLookupResponse,
  MeResponse,
} from "@sm/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { clearPendingInvite, savePendingInvite } from "@/auth/pendingInvite";
import { ADULT_KEYS, getAdultSecure } from "@/auth/secure-storage";
import { currentAdultId, signOut } from "@/auth/session";
import { adminApi } from "@/features/admin/adminApi";
import { StaffNotificationsPrompt } from "@/features/coach/StaffNotificationsPrompt";
import { coversSchedule } from "@/features/coach/TeamsGate";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import {
  ACCEPT,
  ACCEPT_LEAGUE,
  INVITE_ADDRESS,
  type RoleFacts,
  teamPlace,
} from "@/features/staff/wording";
import { isPushAvailable, unregisterThisPhone } from "@/push/registration";
import { Button, Heading, IconButton, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  close: { flexDirection: "row" as const, justifyContent: "flex-end" as const },
  actions: { gap: t.space.sm },
}));

type Valid = Extract<AdminInviteLookupResponse, { state: "valid" }>;
type Closed = "invalid" | "already" | "already_league" | "own" | "already_on_team";
type ValidLeague = Extract<AdminInviteLookupResponse, { state: "valid_league" }>;
type Staff = Extract<AdminInviteAcceptResponse, { state: "staff" }>;
type Outcome = Closed | "alerts" | "joined" | "no_email";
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

/** Whether the Manage tab shows for this person: the rule of the tab bar (`(tabs)/_layout.tsx`). */
const showsManage = (me: MeResponse): boolean =>
  me.admin.orgCount + me.admin.leagueCount + me.teams.count > 0;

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
    router.replace(me !== null && showsManage(me) ? "/(tabs)/admin" : "/(tabs)/home");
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

/** 025: the signed-in address is not the one the invite was sent to. Says only the masked address. */
function WrongAddressView({
  maskedEmail,
  onSwitch,
  onClose,
  busy,
}: {
  maskedEmail: string;
  onSwitch: () => void;
  onClose: () => void;
  busy: boolean;
}) {
  const ref = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(ref, true);
  return (
    <>
      <Heading ref={ref} testID="admin-accept-wrong-address">
        {INVITE_ADDRESS.wrongTitle}
      </Heading>
      <Text tone="muted">{INVITE_ADDRESS.wrongBody(maskedEmail)}</Text>
      <Button
        label={INVITE_ADDRESS.switchAccount}
        testID="admin-accept-switch-account"
        loading={busy}
        onPress={onSwitch}
      />
      <Button
        variant="secondary"
        label={INVITE_ADDRESS.close}
        testID="admin-accept-close"
        onPress={onClose}
      />
    </>
  );
}

/** 025: an invite made for a phone number can't be accepted. */
function NoEmailView({ onClose }: { onClose: () => void }) {
  const ref = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(ref, true);
  return (
    <>
      <Heading ref={ref} testID="admin-accept-no-email">
        {INVITE_ADDRESS.noEmailTitle}
      </Heading>
      <Text tone="muted">{INVITE_ADDRESS.noEmailBody}</Text>
      <Button label={INVITE_ADDRESS.close} testID="admin-accept-close" onPress={onClose} />
    </>
  );
}

/**
 * FR-010: shown after Accept when the head place was taken (joined as assistant) or the team was archived (on staff, no
 * team). `team` and `headLabel` come from the lookup the screen holds; `assistantLabel` from the accept answer.
 */
function JoinedView({
  result,
  invite,
  onContinue,
}: {
  result: Staff;
  invite: Valid | null;
  onContinue: () => void;
}) {
  const ref = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(ref, true);
  const assistant = result.positionLabel ?? "assistant";
  const orgName = invite?.orgName ?? "the organization";
  const headTaken = result.headTaken && !result.noTeam;
  return (
    <>
      <Heading ref={ref} testID="admin-accept-joined">
        {headTaken
          ? ACCEPT.joinedAs(invite?.team?.name ?? "the team", assistant)
          : ACCEPT.joinedOrg(orgName)}
      </Heading>
      <Text tone="muted">
        {headTaken
          ? ACCEPT.joinedHeadTakenBody(invite?.team?.positionLabel ?? "Head", assistant)
          : ACCEPT.joinedNoTeamBody}
      </Text>
      <Button label={ACCEPT.continue} testID="admin-accept-continue" onPress={onContinue} />
    </>
  );
}

/**
 * D19: the staff-alerts ask comes right after Accept, before the Joined view and the landing, for a non-admin role, when this phone can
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

/** An org-wide role's ask says nothing about teams (007 R8); a team role gets the Teams ask (`push.staff_notices.v3`, 025). */
const alertsVariant = (invite: Valid): "teams" | "invite_org" =>
  invite.role.scope === "org" ? "invite_org" : "teams";

/** Who invited you, to be an admin of what (FR-015), then Accept or Decline. */
function InvitationView({
  invite,
  token,
  onClose,
  onOutcome,
  onAccepted,
  onWrongAddress,
}: {
  invite: Valid;
  token: string;
  onClose: () => void;
  onOutcome: (o: Outcome) => void;
  onAccepted: (res: AdminInviteAcceptResponse) => Promise<void>;
  onWrongAddress: () => void;
}) {
  const styles = useStyles();
  const land = useLand();
  const ref = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(ref, true);

  const onError = (error: unknown) => {
    if (isApiError(error, "invite_invalid")) onOutcome("invalid");
    else if (isApiError(error, "cannot_accept_own_invite")) onOutcome("own");
    else if (isApiError(error, "invite_no_email")) onOutcome("no_email");
    else if (isApiError(error, "invite_wrong_address")) onWrongAddress();
  };
  const accept = useMutation({
    mutationFn: () => adminApi.acceptInvite(token),
    onSuccess: onAccepted,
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
            ? ACCEPT.adminSecondStep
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
 * Accept or Decline. Accept makes the caller a league admin at once and opens the
 * Admin tab, whose gate sets up the second step; no staff-alerts ask (a league-only admin gets no notices, FR-014).
 */
function LeagueInvitationView({
  invite,
  token,
  onClose,
  onOutcome,
  onAccepted,
  onWrongAddress,
}: {
  invite: ValidLeague;
  token: string;
  onClose: () => void;
  onOutcome: (o: Outcome) => void;
  onAccepted: (res: AdminInviteAcceptResponse) => Promise<void>;
  onWrongAddress: () => void;
}) {
  const styles = useStyles();
  const land = useLand();
  const ref = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(ref, true);
  const onError = (error: unknown) => {
    if (isApiError(error, "invite_invalid")) onOutcome("invalid");
    else if (isApiError(error, "cannot_accept_own_invite")) onOutcome("own");
    else if (isApiError(error, "invite_no_email")) onOutcome("no_email");
    else if (isApiError(error, "invite_wrong_address")) onWrongAddress();
  };
  const accept = useMutation({
    mutationFn: () => adminApi.acceptInvite(token),
    onSuccess: onAccepted,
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
 * Accept admin invite (US1-1, US1-2, US2-2, US2-4, FR-014, FR-015; 025). Opened from a link at
 * `/admin-invite/accept?t=<token>`. Accepting makes the caller an admin or staff at once (025): an admin lands on the
 * Admin tab (its MFA gate then walks them through setup), staff on their team page when they can open it, with the
 * alerts ask first and the Joined view when the head place was taken or the team was archived. Only the invited email
 * address can accept (the wrong-address and no-email views). Closing and declining end on Kids. The token is read once and cleared from the route and the pending-invite store as
 * soon as the lookup has loaded.
 */
export default function AcceptAdminInvite() {
  const router = useRouter();
  const land = useLand();
  const queryClient = useQueryClient();
  const param = useStringParam("t");
  const [token] = useState(param);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [staffResult, setStaffResult] = useState<Staff | null>(null);
  const [leaving, setLeaving] = useState(false);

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
  const freshMe = (): Promise<MeResponse | null> =>
    queryClient
      .fetchQuery({ queryKey: queryKeys.me, queryFn: api.me, staleTime: 0 })
      .catch(() => null);
  const openAdmin = async (homeIfHidden = false): Promise<void> => {
    const me = await freshMe();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    router.dismissTo(homeIfHidden && me && !showsManage(me) ? "/(tabs)/home" : "/(tabs)/admin");
  };
  const data = lookup.data;

  /** Where a staff Accept lands: Manage (Home when the Manage tab is hidden for this person, e.g. no team and no admin role), then the team page when the person can open it (Back goes to the Manage root). */
  const landStaff = async (res: Staff) => {
    await openAdmin(!res.teamId);
    if (res.teamId) {
      router.push({ pathname: "/(tabs)/admin/teams/[teamId]", params: { teamId: res.teamId } });
    }
  };
  /** After the alerts ask: the Joined view when the head place was taken or the team was archived, else the landing. */
  const afterAlerts = (res: Staff) => {
    if (res.headTaken || res.noTeam) setOutcome("joined");
    else void landStaff(res);
  };
  const onAccepted = async (res: AdminInviteAcceptResponse) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.me }),
      queryClient.invalidateQueries({ queryKey: queryKeys.notices }),
      queryClient.invalidateQueries({ queryKey: queryKeys.myTeams }),
    ]);
    if (res.state === "admin") await openAdmin();
    else if (res.state === "already_admin") setOutcome("already");
    else if (res.state === "already_on_team") setOutcome("already_on_team");
    else if (res.state === "already_league_admin") setOutcome("already_league");
    else {
      setStaffResult(res);
      if (data?.state === "valid" && (await asksForAlerts(data))) setOutcome("alerts");
      else afterAlerts(res);
    }
  };
  const onWrongAddress = () => void lookup.refetch();

  // Sign out, keeping the invite for the next sign-in (the pending-invite store survives sign-out): the screen opens
  // again for this token once the right address has signed in.
  const switchAccount = async () => {
    setLeaving(true);
    try {
      await signOut("local", async () => {
        await savePendingInvite(token, Date.now(), "admin");
        await unregisterThisPhone();
      });
    } catch {
      setLeaving(false);
    }
  };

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
  } else if (outcome === "no_email" || data?.state === "no_email") {
    body = <NoEmailView onClose={close} />;
  } else if (data?.state === "wrong_address") {
    body = (
      <WrongAddressView
        maskedEmail={data.maskedEmail}
        onSwitch={() => void switchAccount()}
        onClose={close}
        busy={leaving}
      />
    );
  } else if (outcome === "joined" && staffResult) {
    body = (
      <JoinedView
        result={staffResult}
        invite={data?.state === "valid" ? data : null}
        onContinue={() => void landStaff(staffResult)}
      />
    );
  } else if (outcome === "alerts") {
    return (
      <>
        <Stack.Screen options={{ title: "Invitation" }} />
        <StaffNotificationsPrompt
          variant={data?.state === "valid" ? alertsVariant(data) : "teams"}
          onDone={() => (staffResult ? afterAlerts(staffResult) : void land())}
        />
      </>
    );
  } else if (outcome && outcome !== "joined") {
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
        onAccepted={onAccepted}
        onWrongAddress={onWrongAddress}
      />
    );
  } else if (data?.state === "valid_league") {
    body = (
      <LeagueInvitationView
        invite={data}
        token={token}
        onClose={close}
        onOutcome={setOutcome}
        onAccepted={onAccepted}
        onWrongAddress={onWrongAddress}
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
