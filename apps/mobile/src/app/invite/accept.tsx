import type { LookupResponse } from "@sm/contracts";
import { possessive, relationshipLabel } from "@sm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { clearPendingInvite, savePendingInvite } from "@/auth/pendingInvite";
import { signOut } from "@/auth/session";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { INVITE_ADDRESS } from "@/features/staff/wording";
import { unregisterThisPhone } from "@/push/registration";
import { Button, Heading, IconButton, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  close: { flexDirection: "row" as const, justifyContent: "flex-end" as const },
  actions: { gap: t.space.sm },
}));

type Valid = Extract<LookupResponse, { state: "valid" }>;
type Closed = "invalid" | "already" | "own";
/** What a failed accept or decline can leave the screen showing: a closed view, or one of the two address views (025). */
type Outcome = Closed | "no_email";
const CLOSED: Record<Closed, { testID: string; title: string; body: string }> = {
  invalid: {
    testID: "accept-invalid",
    title: "This invite is no longer valid",
    body: "It may have been used, cancelled or expired. Ask the person who invited you for a new link.",
  },
  already: {
    testID: "accept-already",
    title: "You’re already a guardian of this child",
    body: "Nothing changed. You can find the child under Family.",
  },
  own: {
    testID: "accept-own",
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
      <Button label="Close" testID="accept-close" onPress={onClose} />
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
      <Heading ref={ref} testID="accept-wrong-address">
        {INVITE_ADDRESS.wrongTitle}
      </Heading>
      <Text tone="muted">{INVITE_ADDRESS.wrongBody(maskedEmail)}</Text>
      <Button
        label={INVITE_ADDRESS.switchAccount}
        testID="accept-switch-account"
        loading={busy}
        onPress={onSwitch}
      />
      <Button
        variant="secondary"
        label={INVITE_ADDRESS.close}
        testID="accept-close"
        onPress={onClose}
      />
    </>
  );
}

/** 025: an invite made for a phone number (before invites became email-only) can't be accepted. */
function NoEmailView({ onClose }: { onClose: () => void }) {
  const ref = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(ref, true);
  return (
    <>
      <Heading ref={ref} testID="accept-no-email">
        {INVITE_ADDRESS.noEmailTitle}
      </Heading>
      <Text tone="muted">{INVITE_ADDRESS.noEmailBody}</Text>
      <Button label={INVITE_ADDRESS.close} testID="accept-close" onPress={onClose} />
    </>
  );
}

/** Invitation: who invited you, to be whose what (FR-017), then Accept or Decline. */
function InvitationView({
  invite,
  token,
  onClose,
  onOutcome,
  onWrongAddress,
}: {
  invite: Valid;
  token: string;
  onClose: () => void;
  onOutcome: (o: Outcome) => void;
  /** The answer said the address is wrong: the screen refetches the lookup and shows that view. */
  onWrongAddress: () => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const ref = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(ref, true);

  const onError = (error: unknown) => {
    if (isApiError(error, "invite_invalid")) onOutcome("invalid");
    else if (isApiError(error, "cannot_accept_own_invite")) onOutcome("own");
    else if (isApiError(error, "invite_no_email")) onOutcome("no_email");
    else if (isApiError(error, "invite_wrong_address")) onWrongAddress();
  };
  const accept = useMutation({
    mutationFn: () => api.acceptInvite(token),
    onSuccess: async (res) => {
      if (res.state === "already_guardian") {
        onOutcome("already");
        return;
      }
      // Access is at once (025): the child page opens in the Family tab and this modal is gone.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.children }),
        queryClient.invalidateQueries({ queryKey: queryKeys.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.notices }),
      ]);
      router.dismissTo({ pathname: "/(tabs)/kids/[childId]", params: { childId: res.childId } });
    },
    onError,
  });
  const decline = useMutation({
    mutationFn: () => api.declineInvite(token),
    onSuccess: () => router.replace("/(tabs)/kids"),
    onError,
  });
  const busy = accept.isPending || decline.isPending;
  const sentence = `${invite.inviterFirstName} invited you to be ${possessive(invite.childFirstName)} ${relationshipLabel(invite.relationship).toLowerCase()}.`;

  return (
    <>
      <View style={styles.close}>
        <IconButton icon="close" label="Close" testID="accept-close" onPress={onClose} />
      </View>
      <Heading ref={ref} testID="accept-sentence">
        {sentence}
      </Heading>
      <Text tone="muted" testID="accept-effect">
        {`When you accept, you’ll see ${possessive(invite.childFirstName)} profile and updates straight away.`}
      </Text>
      <View style={styles.actions}>
        <Button
          label="Accept"
          testID="accept-submit"
          loading={accept.isPending}
          disabled={busy}
          onPress={() => accept.mutate()}
        />
        <Button
          variant="secondary"
          label="Decline"
          testID="accept-decline"
          disabled={busy}
          onPress={() => decline.mutate()}
        />
      </View>
      <ActionError error={accept.error} testID="accept-error" onRetry={() => accept.mutate()} />
      <ActionError error={decline.error} testID="accept-error" onRetry={() => decline.mutate()} />
    </>
  );
}

/**
 * Accept invite (US2-2, US2-3, US2-5, US2-6, FR-016, FR-017; 025). Opened from a link at
 * `/invite/accept?t=<token>`. Accepting makes the caller a guardian at once and opens the child's page in the Family
 * tab (`dismissTo`); only the invited email address can accept (the wrong-address and no-email views). Closing and
 * declining end on Kids. The token is read once and cleared from the route and from the pending-invite store as soon
 * as the lookup has loaded; "Sign out and use another email" saves it again before signing out.
 */
export default function AcceptInvite() {
  const router = useRouter();
  const param = useStringParam("t");
  const [token] = useState(param);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [leaving, setLeaving] = useState(false);

  const lookup = useQuery({
    queryKey: ["invites", "lookup"] as const,
    queryFn: () => api.lookupInvite(token),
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
  const data = lookup.data;

  // Sign out, keeping the invite for the next sign-in (the pending-invite store survives sign-out), so the accept
  // screen opens again for this token once the right address has signed in.
  const switchAccount = async () => {
    setLeaving(true);
    try {
      await signOut("local", async () => {
        await savePendingInvite(token, Date.now(), "guardian");
        await unregisterThisPhone();
      });
    } catch {
      setLeaving(false);
    }
  };

  // Already a guardian of that child (edge case): the screen says so, and the API closes the invite when it is
  // asked to accept it (contracts/api.md). Without this call the invite stayed open, counting toward the limit of 8.
  const closeInvite = useMutation({ mutationFn: () => api.acceptInvite(token) });
  const alreadyGuardian = data?.state === "already_guardian";
  const closedRef = useRef(false);
  useEffect(() => {
    if (!alreadyGuardian || closedRef.current) return;
    closedRef.current = true;
    closeInvite.mutate();
  }, [alreadyGuardian, closeInvite]);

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
  } else if (outcome) body = <ClosedView kind={outcome} onClose={close} />;
  else if (data?.state === "valid") {
    body = (
      <InvitationView
        invite={data}
        token={token}
        onClose={close}
        onOutcome={setOutcome}
        onWrongAddress={() => void lookup.refetch()}
      />
    );
  } else if (data) {
    const kind: Closed =
      data.state === "already_guardian"
        ? "already"
        : data.state === "own_invite"
          ? "own"
          : "invalid";
    body = <ClosedView kind={kind} onClose={close} />;
  }

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Invitation" }} />
      {body}
    </Screen>
  );
}
