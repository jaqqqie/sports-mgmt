import type { AdminInviteRow } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { type ComponentRef, useRef, useState } from "react";
import { Modal, Share, View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { ActionError } from "@/features/common/errors";
import { formatWhen } from "@/features/common/format";
import { Button, Card, Heading, makeStyles, Text } from "@/ui";
import { adminApi } from "./adminApi";
import { useAdminFailure } from "./useAdminQueries";

const useStyles = makeStyles((t) => ({
  overlay: {
    flex: 1,
    backgroundColor: t.color.overlay,
    justifyContent: "flex-end" as const,
    alignItems: "center" as const,
    padding: t.space.lg,
  },
  box: { width: "100%" as const, maxWidth: t.layout.maxContentWidth },
  actions: { gap: t.space.sm, marginTop: t.space.sm },
}));

const INVALID = { invite_invalid: "This invite is no longer pending." } as const;

/** Opens the system share sheet. Dismissing it is not an error. */
async function shareMessage(message: string): Promise<void> {
  try {
    await Share.share({ message });
  } catch {
    // the sheet could not open; the in-app Copy link still works
  }
}

function SheetBody({
  orgId,
  invite,
  onClose,
}: {
  orgId: string;
  invite: AdminInviteRow;
  onClose: () => void;
}) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const onFailure = useAdminFailure(orgId);
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useInitialFocus(titleRef);
  const [confirming, setConfirming] = useState(false);
  const [fresh, setFresh] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const refreshOrg = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });

  const reshare = useMutation({
    mutationFn: () => adminApi.reshareInvite(invite.inviteId),
    onSuccess: async (res) => {
      setFresh({ url: res.inviteUrl, expiresAt: res.expiresAt });
      setCopied(false);
      void refreshOrg();
      await shareMessage(res.shareMessage);
    },
    onError: onFailure,
  });
  const revoke = useMutation({
    mutationFn: () => adminApi.revokeInvite(invite.inviteId),
    onSuccess: () => {
      void refreshOrg();
      onClose();
    },
    onError: (error) => {
      setConfirming(false);
      onFailure(error);
    },
  });

  const copy = async () => {
    if (!fresh) return;
    await Clipboard.setStringAsync(fresh.url);
    setCopied(true);
  };

  return (
    <View style={styles.overlay} accessibilityViewIsModal testID="org-invite-sheet">
      <View style={styles.box}>
        <Card>
          {confirming ? (
            <>
              <Heading level="heading">{`Revoke the invite for ${invite.inviteeName}?`}</Heading>
              <Text ref={titleRef}>
                The link stops working at once. You can invite them again later.
              </Text>
              <View style={styles.actions}>
                <Button
                  label="Revoke"
                  variant="danger"
                  testID="org-invite-revoke-confirm"
                  loading={revoke.isPending}
                  onPress={() => revoke.mutate()}
                />
                <Button
                  label="Cancel"
                  variant="secondary"
                  testID="org-invite-revoke-cancel"
                  onPress={() => setConfirming(false)}
                />
              </View>
            </>
          ) : (
            <>
              <Heading level="heading">{`Invite for ${invite.inviteeName}`}</Heading>
              <Text ref={titleRef} tone="muted">
                {fresh
                  ? `New link ready. The old link no longer works. It works until ${formatWhen(fresh.expiresAt)}.`
                  : `Invited by ${invite.inviterName}. The link works until ${formatWhen(invite.expiresAt)}.`}
              </Text>
              <View style={styles.actions}>
                <Button
                  label="Share again"
                  testID="org-invite-share-again"
                  loading={reshare.isPending}
                  onPress={() => reshare.mutate()}
                />
                {fresh ? (
                  <Button
                    label="Copy link"
                    variant="secondary"
                    testID="admin-invite-copy-link"
                    onPress={() => void copy()}
                  />
                ) : null}
                {copied ? (
                  <View accessibilityLiveRegion="polite">
                    <Text tone="success" testID="admin-invite-copied">
                      Link copied.
                    </Text>
                  </View>
                ) : null}
                <ActionError
                  error={reshare.error}
                  testID="org-invite-error"
                  byCode={INVALID}
                  onRetry={() => reshare.mutate()}
                />
                <Button
                  label="Revoke invite"
                  variant="danger"
                  testID="org-invite-revoke"
                  onPress={() => {
                    reshare.reset();
                    setConfirming(true);
                  }}
                />
                <ActionError
                  error={revoke.error}
                  testID="org-invite-error"
                  byCode={INVALID}
                  onRetry={() => revoke.mutate()}
                />
                <Button
                  label="Close"
                  variant="secondary"
                  testID="org-invite-sheet-close"
                  onPress={onClose}
                />
              </View>
            </>
          )}
        </Card>
      </View>
    </View>
  );
}

/**
 * The action sheet of a pending admin invite (US2-3): Share again (a new link, the old one stops working, the
 * share sheet opens, the link can be copied here) and Revoke (asks first, in the same sheet: one modal at a
 * time). Closed by Close, Android back, or after a revoke.
 */
export function InviteRowActions({
  orgId,
  invite,
  onClose,
}: {
  orgId: string;
  invite: AdminInviteRow | null;
  onClose: () => void;
}) {
  if (!invite) return null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <SheetBody key={invite.inviteId} orgId={orgId} invite={invite} onClose={onClose} />
    </Modal>
  );
}
