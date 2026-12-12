import type { LookupResponse } from "@sm/contracts";
import { possessive, relationshipLabel } from "@sm/domain";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { clearPendingInvite } from "@/auth/pendingInvite";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { Button, Heading, IconButton, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  close: { flexDirection: "row" as const, justifyContent: "flex-end" as const },
  actions: { gap: t.space.sm },
}));

type Valid = Extract<LookupResponse, { state: "valid" }>;
type Closed = "invalid" | "already" | "own";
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

/** The managing guardian confirms, and may no longer be the inviter (FR-018), so the screen names the role, not a person. */
function WaitingView({
  childFirstName,
  onClose,
}: {
  childFirstName: string | null;
  onClose: () => void;
}) {
  const ref = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(ref, true);
  return (
    <>
      <Heading ref={ref} testID="accept-waiting">
        {`Waiting for ${childFirstName ? `${possessive(childFirstName)} managing guardian` : "the managing guardian"} to confirm`}
      </Heading>
      <Text tone="muted">
        You don’t have access yet. You’ll get a notice in Activity once it is confirmed.
      </Text>
      <Button label="Done" testID="accept-close" onPress={onClose} />
    </>
  );
}

/** Invitation: who invited you, to be whose what (FR-017), then Accept or Decline. */
function InvitationView({
  invite,
  token,
  onClose,
  onOutcome,
}: {
  invite: Valid;
  token: string;
  onClose: () => void;
  onOutcome: (o: Closed | "waiting") => void;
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
    mutationFn: () => api.acceptInvite(token),
    onSuccess: (res) => onOutcome(res.state === "already_guardian" ? "already" : "waiting"),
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
      <Text tone="muted">
        {`You’ll only get access once ${possessive(invite.childFirstName)} managing guardian confirms it’s you.`}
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
 * Accept invite (US2-2, US2-3, US2-5, US2-6, FR-016, FR-017). Opened from a link at
 * `/invite/accept?t=<token>`. Accepting grants nothing: the managing guardian confirms (FR-018).
 * Closing, declining and accepting all end on Kids. The token is read once and cleared from the
 * route and from the pending-invite store as soon as the lookup has loaded.
 */
export default function AcceptInvite() {
  const router = useRouter();
  const param = useStringParam("t");
  const [token] = useState(param);
  const [outcome, setOutcome] = useState<Closed | "waiting" | null>(null);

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
  } else if (outcome === "waiting") {
    body = (
      <WaitingView
        childFirstName={data?.state === "valid" ? data.childFirstName : null}
        onClose={close}
      />
    );
  } else if (outcome) body = <ClosedView kind={outcome} onClose={close} />;
  else if (data?.state === "valid") {
    body = <InvitationView invite={data} token={token} onClose={close} onOutcome={setOutcome} />;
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
