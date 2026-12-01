import { relationshipLabel } from "@sm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, AlertText, LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { Button, Heading, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ actions: { gap: t.space.sm } }));

/**
 * Confirm acceptance (US2-3, US2-4, FR-018). The managing guardian sees who accepted (name and
 * sign-in email: the only place an email is shown, FR-020) and who the invite was meant for, then
 * confirms or rejects. An acceptance that expired (410) can't be confirmed.
 */
export default function ConfirmAcceptance() {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const childId = useStringParam("childId");
  const inviteId = useStringParam("inviteId");
  const originBack = useOriginBack(childId);
  const [expired, setExpired] = useState(false);

  const acceptance = useQuery({
    queryKey: queryKeys.acceptance(inviteId),
    queryFn: () => api.acceptance(inviteId),
    enabled: inviteId !== "",
    retry: retryTransient,
    // The accepter's email is not kept around: drop it as soon as the screen is gone.
    gcTime: 0,
  });

  const sentenceRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(sentenceRef, acceptance.isSuccess && !expired);

  // This route has no child in its path to the API, so a lost invite (404) goes to Kids here.
  const notFound = isApiError(acceptance.error, "not_found");
  useEffect(() => {
    if (notFound) router.replace("/(tabs)/kids");
  }, [notFound, router]);
  const gone = isApiError(acceptance.error, "invite_invalid");

  const toChild = () =>
    router.dismissTo({ pathname: "/(tabs)/kids/[childId]", params: { childId } });

  const confirm = useMutation({
    mutationFn: () => api.confirmInvite(inviteId),
    onSuccess: ({ child }) => {
      queryClient.setQueryData(queryKeys.child(child.id), child);
      void queryClient.invalidateQueries({ queryKey: queryKeys.childActivity(child.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notices });
      toChild();
    },
    onError: (e) => {
      if (isApiError(e, "invite_invalid")) setExpired(true);
    },
  });
  const reject = useMutation({
    mutationFn: () => api.rejectInvite(inviteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.child(childId), exact: true });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notices });
      toChild();
    },
    onError: (e) => {
      if (isApiError(e, "invite_invalid")) setExpired(true);
    },
  });

  const a = acceptance.data;
  const sentence = a
    ? `${a.accepter.firstName} ${a.accepter.lastName} (${a.accepter.email}) accepted the invite for ${a.inviteeName} (${relationshipLabel(a.relationship).toLowerCase()}, sent to ${a.intendedContact.value}).`
    : "";
  const busy = confirm.isPending || reject.isPending;

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Confirm guardian", ...originBack }} />
      <Heading>Confirm new guardian</Heading>
      {acceptance.isError && !gone && !notFound ? (
        isApiError(acceptance.error, "not_managing") ? (
          <AlertText
            testID="confirm-error"
            message="Only the managing guardian can confirm this."
          />
        ) : (
          <LoadError error={acceptance.error} onRetry={() => void acceptance.refetch()} />
        )
      ) : null}
      {gone || expired ? (
        <Text testID="confirm-expired">
          This acceptance has expired or was already answered. Ask them to open the invite link
          again, or send a new invite.
        </Text>
      ) : null}
      {a && !expired ? (
        <>
          <Text ref={sentenceRef} testID="confirm-sentence">
            {sentence}
          </Text>
          <Text tone="muted">
            Only confirm if this is the person who was meant to be invited. They get access to the
            child once you do.
          </Text>
          <View style={styles.actions}>
            <Button
              label="Confirm"
              testID="confirm-accept"
              loading={confirm.isPending}
              disabled={busy}
              onPress={() => confirm.mutate()}
            />
            <Button
              variant="secondary"
              label="That’s not who I invited"
              testID="confirm-reject"
              loading={reject.isPending}
              disabled={busy}
              onPress={() => reject.mutate()}
            />
          </View>
          <ActionError
            error={confirm.error}
            testID="confirm-error"
            byCode={{ not_managing: "Only the managing guardian can confirm this." }}
            onRetry={() => confirm.mutate()}
          />
          <ActionError
            error={reject.error}
            testID="confirm-error"
            byCode={{ not_managing: "Only the managing guardian can confirm this." }}
            onRetry={() => reject.mutate()}
          />
        </>
      ) : null}
    </Screen>
  );
}
