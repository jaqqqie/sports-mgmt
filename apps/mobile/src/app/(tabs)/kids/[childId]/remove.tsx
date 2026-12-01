import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useChild } from "@/features/children/useChild";
import { ActionError, LoadError } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { Button, Heading, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ actions: { gap: t.space.sm } }));

/**
 * Remove a guardian (US3-1, FR-014, FR-021): a sheet over the child profile. The 404 case (our own
 * access is gone) is handled by the query client: Kids, and "You no longer have access to <name>".
 */
export default function RemoveGuardian() {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const childId = useStringParam("childId");
  const guardianshipId = useStringParam("guardianshipId");
  const child = useChild(childId);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);

  const guardian = child.data?.guardians.find((g) => g.guardianshipId === guardianshipId);
  useFocusWhenReady(headingRef, child.isSuccess);

  const remove = useMutation({
    mutationFn: () => api.removeGuardian(childId, guardianshipId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.child(childId), exact: true });
      void queryClient.invalidateQueries({ queryKey: queryKeys.childActivity(childId) });
      router.back();
    },
  });

  const name = guardian ? `${guardian.firstName} ${guardian.lastName}` : "";
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Remove guardian" }} />
      {child.isError ? (
        <LoadError error={child.error} onRetry={() => void child.refetch()} />
      ) : null}
      {child.isSuccess && !guardian ? (
        <>
          <Heading ref={headingRef} testID="remove-heading">
            This guardian is no longer on the list
          </Heading>
          <Button label="Back" onPress={() => router.back()} />
        </>
      ) : null}
      {child.data && guardian ? (
        <>
          <Heading ref={headingRef} testID="remove-heading">
            {`Remove ${name}?`}
          </Heading>
          <Text testID="remove-sentence">
            {`${name} will lose access to ${child.data.firstName} right away, including on phones where they’re signed in. The other guardians are told.`}
          </Text>
          <View style={styles.actions}>
            <Button
              variant="danger"
              label="Remove"
              testID="remove-confirm"
              loading={remove.isPending}
              onPress={() => remove.mutate()}
            />
            <Button
              variant="secondary"
              label="Cancel"
              testID="remove-cancel"
              disabled={remove.isPending}
              onPress={() => router.back()}
            />
          </View>
          <ActionError
            error={remove.error}
            testID="remove-error"
            byCode={{
              not_managing: "Only the managing guardian can remove guardians.",
              not_eligible_target: "This guardian can’t be removed.",
            }}
            onRetry={() => remove.mutate()}
          />
        </>
      ) : null}
    </Screen>
  );
}
