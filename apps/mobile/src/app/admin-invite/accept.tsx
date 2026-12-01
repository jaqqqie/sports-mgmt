import type { AdminInviteLookupResponse } from "@sm/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { clearPendingInvite } from "@/auth/pendingInvite";
import { adminApi } from "@/features/admin/adminApi";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { Button, Heading, IconButton, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  close: { flexDirection: "row" as const, justifyContent: "flex-end" as const },
  actions: { gap: t.space.sm },
}));

type Valid = Extract<AdminInviteLookupResponse, { state: "valid" }>;
type Closed = "invalid" | "already" | "own";
const CLOSED: Record<Closed, { testID: string; title: string; body: string }> = {
  invalid: {
    testID: "admin-accept-invalid",
    title: "This invite is no longer valid",
    body: "It may have been used, cancelled or expired. Ask the person who invited you for a new link.",
  },
  already: {
    testID: "admin-accept-sentence",
    title: "You’re already an admin of this organization",
    body: "Nothing changed. You can find it under Admin.",
  },
  own: {
    testID: "admin-accept-own",
    title: "This is your own invite",
    body: "Send the link to the person you invited. They open it on their own phone.",
  },
};

function ClosedView({ kind, onClose }: { kind: Closed; onClose: () => void }) {
  const ref = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(ref, true);
  const { testID, title, body } = CLOSED[kind];
  return (
    <>
      <Heading ref={ref} testID={testID}>
        {title}
      </Heading>
      <Text tone="muted">{body}</Text>
      <Button label="Close" testID="admin-accept-close" onPress={onClose} />
    </>
  );
}

function WaitingView({ onClose }: { onClose: () => void }) {
  const ref = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(ref, true);
  return (
    <>
      <Heading ref={ref} testID="admin-accept-waiting">
        Waiting for an admin to confirm
      </Heading>
      <Text tone="muted">
        You’re not an admin yet. You’ll get a notice in Activity once an admin of the organization
        confirms it’s you, and then you’ll set up your second sign-in step.
      </Text>
      <Button label="Done" testID="admin-accept-close" onPress={onClose} />
    </>
  );
}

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
  onOutcome: (o: Closed | "waiting") => void;
  onAdmin: () => Promise<void>;
}) {
  const styles = useStyles();
  const router = useRouter();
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
      else onOutcome(res.state === "already_admin" ? "already" : "waiting");
    },
    onError,
  });
  const decline = useMutation({
    mutationFn: () => adminApi.declineInvite(token),
    onSuccess: () => router.replace("/(tabs)/kids"),
    onError,
  });
  const busy = accept.isPending || decline.isPending;
  const who = invite.inviter.kind === "operator" ? "The Sports app team" : invite.inviter.firstName;
  const sentence = `${who} invited you to be an admin of ${invite.orgName} (${invite.leagueName}).`;

  return (
    <>
      <View style={styles.close}>
        <IconButton icon="close" label="Close" testID="admin-accept-close" onPress={onClose} />
      </View>
      <Heading ref={ref} testID="admin-accept-sentence">
        {sentence}
      </Heading>
      <Text tone="muted">
        {invite.needsConfirmation
          ? "An admin of the organization confirms it’s you first. Then you set up a second sign-in step, with Face ID or an authenticator app, before you see anything."
          : "You set up a second sign-in step next, with Face ID or an authenticator app, before you see anything."}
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
 * Accept admin invite (US1-1, US1-2, US2-2, US2-4, FR-014, FR-015). Opened from a link at
 * `/admin-invite/accept?t=<token>`. An operator invite makes the caller an admin at once and opens the Admin tab
 * (its MFA gate then walks them through setup); a co-admin invite waits for an admin's confirmation. Closing and
 * declining end on Kids. The token is read once and cleared from the route and the pending-invite store as
 * soon as the lookup has loaded.
 */
export default function AcceptAdminInvite() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const param = useStringParam("t");
  const [token] = useState(param);
  const [outcome, setOutcome] = useState<Closed | "waiting" | null>(null);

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

  const close = () => router.replace("/(tabs)/kids");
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
  const alreadyAdmin = data?.state === "already_admin";
  const closedRef = useRef(false);
  useEffect(() => {
    if (!alreadyAdmin || closedRef.current) return;
    closedRef.current = true;
    closeInvite.mutate();
  }, [alreadyAdmin, closeInvite]);

  let body: ReactNode = null;
  if (token === "") body = <ClosedView kind="invalid" onClose={close} />;
  else if (lookup.isError) {
    body = <LoadError error={lookup.error} onRetry={() => void lookup.refetch()} />;
  } else if (outcome === "waiting") body = <WaitingView onClose={close} />;
  else if (outcome) body = <ClosedView kind={outcome} onClose={close} />;
  else if (data?.state === "valid") {
    body = (
      <InvitationView
        invite={data}
        token={token}
        onClose={close}
        onOutcome={setOutcome}
        onAdmin={openAdmin}
      />
    );
  } else if (data) {
    const kind: Closed =
      data.state === "already_admin" ? "already" : data.state === "own_invite" ? "own" : "invalid";
    body = <ClosedView kind={kind} onClose={close} />;
  }

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Admin invitation" }} />
      {body}
    </Screen>
  );
}
