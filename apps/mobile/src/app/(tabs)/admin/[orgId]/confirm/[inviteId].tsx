import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { useAdminFailure, useAdminQueryFailure } from "@/features/admin/useAdminQueries";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { Button, Heading, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ actions: { gap: t.space.sm } }));

/**
 * Confirm admin acceptance (US2-2, FR-016). Any admin who passed the MFA check sees who accepted (name and
 * sign-in email: the only place an email is shown) and who the invite was meant for and where it was sent,
 * then confirms or rejects. An acceptance that expired (410) can't be confirmed.
 */
export default function ConfirmAdminAcceptance() {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const orgId = useStringParam("orgId");
  const inviteId = useStringParam("inviteId");
  const originBack = useOriginBack(orgId, "index");
  const onFailure = useAdminFailure(orgId);
  const [expired, setExpired] = useState(false);

  const acceptance = useQuery({
    queryKey: queryKeys.adminAcceptance(inviteId),
    queryFn: () => adminApi.acceptance(inviteId),
    enabled: inviteId !== "",
    retry: retryTransient,
    // The accepter's email is not kept around: drop it as soon as the screen is gone.
    gcTime: 0,
  });
  useAdminQueryFailure(acceptance.error, orgId);

  const sentenceRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(sentenceRef, acceptance.isSuccess && !expired);

  const gone = isApiError(acceptance.error, "invite_invalid");
  const toOrg = () => router.dismissTo({ pathname: "/(tabs)/admin/[orgId]", params: { orgId } });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.orgActivity(orgId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.notices });
  };
  const onError = (e: unknown) => {
    if (isApiError(e, "invite_invalid")) setExpired(true);
    else onFailure(e);
  };
  const confirm = useMutation({
    mutationFn: () => adminApi.confirmInvite(inviteId),
    onSuccess: (org) => {
      queryClient.setQueryData(queryKeys.org(org.id), org);
      refresh();
      toOrg();
    },
    onError,
  });
  const reject = useMutation({
    mutationFn: () => adminApi.rejectInvite(inviteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
      refresh();
      toOrg();
    },
    onError,
  });

  const a = acceptance.data;
  const sentence = a
    ? `${a.accepter.firstName} ${a.accepter.lastName} (${a.accepter.email}) accepted the admin invite for ${a.inviteeName}, sent to ${a.intendedContact.value}.`
    : "";
  const busy = confirm.isPending || reject.isPending;

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Confirm admin", ...originBack }} />
      <Heading>Confirm new admin</Heading>
      {acceptance.isError && !gone ? (
        <LoadError error={acceptance.error} onRetry={() => void acceptance.refetch()} />
      ) : null}
      {gone || expired ? (
        <Text testID="admin-confirm-expired">
          This acceptance has expired or was already answered. Ask them to open the invite link
          again, or send a new invite.
        </Text>
      ) : null}
      {a && !expired ? (
        <>
          <Text ref={sentenceRef} testID="admin-confirm-sentence">
            {sentence}
          </Text>
          <Text tone="muted">
            Only confirm if this is the person who was meant to be invited. They become an admin of{" "}
            {a.organization.name} once you do, and set up their own second sign-in step.
          </Text>
          <View style={styles.actions}>
            <Button
              label="Confirm"
              testID="admin-confirm-button"
              loading={confirm.isPending}
              disabled={busy}
              onPress={() => confirm.mutate()}
            />
            <Button
              variant="secondary"
              label="That’s not who I invited"
              testID="admin-reject-button"
              loading={reject.isPending}
              disabled={busy}
              onPress={() => reject.mutate()}
            />
          </View>
          <ActionError
            error={confirm.error}
            testID="admin-confirm-error"
            onRetry={() => confirm.mutate()}
          />
          <ActionError
            error={reject.error}
            testID="admin-confirm-error"
            onRetry={() => reject.mutate()}
          />
        </>
      ) : null}
    </Screen>
  );
}
