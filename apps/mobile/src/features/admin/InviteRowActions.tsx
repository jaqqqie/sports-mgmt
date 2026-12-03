import type { AdminInviteRow, StaffInviteRow } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { type ComponentRef, useRef, useState } from "react";
import { Modal, View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { ActionError } from "@/features/common/errors";
import { formatWhen } from "@/features/common/format";
import { shareInviteMessage } from "@/features/staff/shareInvite";
import { useRoles } from "@/features/staff/useRoles";
import { useStaffCache } from "@/features/staff/useStaff";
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

/** An invite whose inviter isn't known (a team's staff list doesn't carry it): the sheet leaves the "Invited by" part out. */
type UnknownInviter = Omit<AdminInviteRow, "inviterName"> & { inviterName?: undefined };

/** An open invite as the sheet shows it: a staff invite also says which team and place it is for. */
export type SheetInvite = AdminInviteRow | StaffInviteRow | UnknownInviter;

function SheetBody({
  orgId,
  invite,
  onClose,
}: {
  orgId: string;
  invite: SheetInvite;
  onClose: () => void;
}) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const onFailure = useAdminFailure(orgId);
  const staffCache = useStaffCache(orgId);
  const { roleOf } = useRoles();
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useInitialFocus(titleRef);
  const [confirming, setConfirming] = useState(false);
  const [fresh, setFresh] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // "3rd–4th White · Head coach": the place a staff invite is for (the position's own label, from the role's data).
  const staff = "team" in invite && invite.team ? invite : null;
  const placeLabel =
    staff?.position && staff.roleKey
      ? roleOf(staff.roleKey)?.positions?.[staff.position]
      : undefined;
  const teamLine = staff?.team
    ? placeLabel
      ? `${staff.team.name} · ${placeLabel}`
      : staff.team.name
    : null;

  const refreshOrg = () => {
    void staffCache.inviteChanged(staff?.team?.seasonId);
    return queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
  };

  const reshare = useMutation({
    mutationFn: () => adminApi.reshareInvite(invite.inviteId),
    onSuccess: async (res) => {
      setFresh({ url: res.inviteUrl, expiresAt: res.expiresAt });
      setCopied(false);
      void refreshOrg();
      await shareInviteMessage(res.shareMessage);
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
              {teamLine ? <Text testID="org-invite-team-line">{teamLine}</Text> : null}
              <Text ref={titleRef} tone="muted">
                {fresh
                  ? `New link ready. The old link no longer works. It works until ${formatWhen(fresh.expiresAt)}.`
                  : `${invite.inviterName ? `Invited by ${invite.inviterName}. ` : ""}The link works until ${formatWhen(invite.expiresAt)}.`}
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
  invite: SheetInvite | null;
  onClose: () => void;
}) {
  if (!invite) return null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <SheetBody key={invite.inviteId} orgId={orgId} invite={invite} onClose={onClose} />
    </Modal>
  );
}
