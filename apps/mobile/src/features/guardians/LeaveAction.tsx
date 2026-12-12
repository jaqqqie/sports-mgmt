import type { ChildDetail, ChildrenListResponse } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError } from "@/features/common/errors";
import { Button, Card, ConfirmDialog, makeStyles, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ wrap: { gap: t.space.md } }));

/**
 * "Leave" on the child's More options page (US3-4..6; 018 FR-009). Shown from the service's `can` flags (`leave`, or `handOff` for the
 * managing guardian who must hand off first), not worked out here:
 *  - a non-managing guardian is asked to confirm, then leaves and lands on the Family list;
 *  - the managing guardian is told to hand off first (US3-5), with a way to do it (with several others: back to the child page's
 *    guardian list, where the hand-off buttons are);
 *  - a sole guardian gets nothing (US3-6: nobody to hand the child to; deleting is a later feature).
 * A `must_hand_off_first` answer from the service (the role changed meanwhile) shows the same message.
 */
export function LeaveAction({ child }: { child: ChildDetail }) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [mustHandOff, setMustHandOff] = useState(false);

  const leave = useMutation({
    mutationFn: () => api.leaveChild(child.id),
    onSuccess: () => {
      queryClient.setQueryData<ChildrenListResponse>(queryKeys.children, (old) =>
        old ? { children: old.children.filter((c) => c.id !== child.id) } : old,
      );
      setAsking(false);
      // 018: Leave sits on More options, two pages above the Family list: pop to it (a `navigate` would push a second list).
      router.dismissTo("/(tabs)/kids");
      queryClient.removeQueries({ queryKey: queryKeys.child(child.id) });
      announce(`You left ${child.firstName}`);
    },
    onError: (error) => {
      setAsking(false);
      if (isApiError(error, "must_hand_off_first")) setMustHandOff(true);
    },
  });

  // The server decides (`can`): a non-managing guardian can leave; a managing one with others is told to hand off first (US3-5).
  if (!child.can.leave && !child.can.handOff) return null;

  const others = child.guardians.filter((g) => !g.isMe);
  const goHandOff = () => {
    const only = others.length === 1 ? others[0] : undefined;
    if (only) {
      router.push({
        pathname: "/(tabs)/kids/[childId]/hand-off",
        params: { childId: child.id, guardianshipId: only.guardianshipId },
      });
      return;
    }
    setMustHandOff(false);
    // 018: the guardian list is on the child page, one page down from More options.
    router.back();
    announce("Choose who becomes the managing guardian from the guardian list");
  };

  return (
    <View style={styles.wrap}>
      <Button
        variant="secondary"
        label="Leave as guardian"
        testID="child-leave"
        onPress={() => {
          leave.reset();
          if (child.can.leave) setAsking(true);
          else setMustHandOff(true);
        }}
      />
      {mustHandOff ? (
        <Card>
          <Text testID="leave-handoff-first">
            You’re the managing guardian. Hand off the managing role to another guardian before you
            leave.
          </Text>
          <Button
            label="Hand off the managing role"
            testID="leave-go-handoff"
            onPress={goHandOff}
          />
          <Button
            variant="secondary"
            label="Not now"
            testID="leave-handoff-dismiss"
            onPress={() => setMustHandOff(false)}
          />
        </Card>
      ) : null}
      {leave.isError && !mustHandOff ? (
        <ActionError
          error={leave.error}
          testID="leave-error"
          byCode={{ last_guardian: "You’re the only guardian, so you can’t leave." }}
          onRetry={() => leave.mutate()}
        />
      ) : null}
      <ConfirmDialog
        visible={asking}
        testIDPrefix="leave"
        title={`Leave ${child.firstName}?`}
        message={`You’ll lose access to ${child.firstName} right away. The other guardians are told.`}
        confirmLabel="Leave"
        cancelLabel="Cancel"
        destructive
        onConfirm={() => leave.mutate()}
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}
