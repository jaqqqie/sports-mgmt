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
 * Hand off the managing role (US3-3, FR-022). `guardianshipId` is the guardian who becomes managing.
 * You stay a guardian with equal access, without the management controls.
 */
export default function HandOff() {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const childId = useStringParam("childId");
  const guardianshipId = useStringParam("guardianshipId");
  const child = useChild(childId);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);

  const target = child.data?.guardians.find((g) => g.guardianshipId === guardianshipId);
  useFocusWhenReady(headingRef, child.isSuccess);

  const handOff = useMutation({
    mutationFn: () => api.handOff(childId, { toGuardianshipId: guardianshipId }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.child(childId), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.childActivity(childId) });
      router.back();
    },
  });

  const name = target ? `${target.firstName} ${target.lastName}` : "";
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Hand off managing" }} />
      {child.isError ? (
        <LoadError error={child.error} onRetry={() => void child.refetch()} />
      ) : null}
      {child.isSuccess && !target ? (
        <>
          <Heading ref={headingRef} testID="handoff-heading">
            This guardian is no longer on the list
          </Heading>
          <Button label="Back" onPress={() => router.back()} />
        </>
      ) : null}
      {child.data && target ? (
        <>
          <Heading ref={headingRef} testID="handoff-heading">
            {`Make ${name} the managing guardian?`}
          </Heading>
          <Text testID="handoff-sentence">
            {`${name} becomes the managing guardian of ${child.data.firstName} right away: they can invite, remove and confirm guardians. You stay a guardian with the same access, without those controls. Everyone is told.`}
          </Text>
          <View style={styles.actions}>
            <Button
              label="Hand off"
              testID="handoff-confirm"
              loading={handOff.isPending}
              onPress={() => handOff.mutate()}
            />
            <Button
              variant="secondary"
              label="Cancel"
              testID="handoff-cancel"
              disabled={handOff.isPending}
              onPress={() => router.back()}
            />
          </View>
          <ActionError
            error={handOff.error}
            testID="handoff-error"
            byCode={{
              not_managing: "Only the managing guardian can hand off the role.",
              not_eligible_target: "This guardian can’t become the managing guardian.",
            }}
            onRetry={() => handOff.mutate()}
          />
        </>
      ) : null}
    </Screen>
  );
}
