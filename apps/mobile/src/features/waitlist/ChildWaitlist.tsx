import type { ChildWaitlistEntry } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, createRef, type RefObject, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { describeError } from "@/features/common/errors";
import { Button, ConfirmDialog, makeStyles, Text } from "@/ui";
import { waitlistApi } from "./waitlistApi";
import { ENTRY } from "./wording";

const useStyles = makeStyles((t) => ({ row: { gap: t.space.xs } }));

type ButtonRef = RefObject<ComponentRef<typeof Button> | null>;

/**
 * 050: the child's places in line on their page: division, season and club, then the position, or the offer with "Finish sign-up"
 * and "No thanks". Leaving and turning down ask first; Cancel returns focus to the button, and leaving focuses `onGone`'s target.
 */
export function ChildWaitlist({
  childId,
  childName,
  entries,
  onFinish,
  onGone,
}: {
  childId: string;
  childName: string;
  entries: readonly ChildWaitlistEntry[];
  onFinish: (opener: RefObject<unknown>, code: string) => void;
  onGone: () => void;
}) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const refs = useRef(new Map<string, ButtonRef>()).current;
  const refOf = (key: string): ButtonRef => {
    let ref = refs.get(key);
    if (!ref) {
      ref = createRef();
      refs.set(key, ref);
    }
    return ref;
  };
  const [asking, setAsking] = useState<ChildWaitlistEntry | null>(null);

  const refresh = () =>
    Promise.all(
      [
        queryKeys.childRegistrations(childId),
        queryKeys.childActivity(childId),
        queryKeys.needsYou,
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  const done = async () => {
    setAsking(null);
    await refresh();
    onGone();
  };
  const leave = useMutation({
    mutationFn: (entryId: string) => waitlistApi.leave(childId, entryId),
    onSuccess: async () => {
      announce(ENTRY.leave);
      await done();
    },
    // Already ended (the other guardian, or the club): there is nothing left to leave.
    onError: async (error) => {
      if (isApiError(error, "gone")) await done();
    },
  });

  const words = asking?.offerUntil ? ENTRY.declineAsk : ENTRY.leaveAsk;
  return (
    <>
      {entries.map((e) => (
        <View key={e.entryId} testID={`child-waitlist-${e.entryId}`} style={styles.row}>
          <Text variant="label">{e.divisionName}</Text>
          <Text>{ENTRY.seasonLine(e.seasonName, e.orgName)}</Text>
          <Text testID={`waitlist-status-${e.entryId}`}>
            {e.offerUntil
              ? ENTRY.offered(e.offerUntil)
              : e.position === null
                ? ""
                : ENTRY.position(e.position)}
          </Text>
          {e.offerUntil ? (
            <Button
              ref={refOf(`finish-${e.entryId}`)}
              label={ENTRY.finish}
              accessibilityLabel={`${ENTRY.finish}, ${e.divisionName}`}
              testID={`waitlist-finish-${e.entryId}`}
              onPress={() => onFinish(refOf(`finish-${e.entryId}`), e.code)}
            />
          ) : null}
          <Button
            ref={refOf(e.entryId)}
            variant="secondary"
            label={e.offerUntil ? ENTRY.noThanks : ENTRY.leave}
            accessibilityLabel={`${e.offerUntil ? ENTRY.noThanks : ENTRY.leave}, ${e.divisionName}`}
            testID={`waitlist-leave-${e.entryId}`}
            onPress={() => {
              leave.reset();
              setAsking(e);
            }}
          />
        </View>
      ))}
      <ConfirmDialog
        visible={asking !== null}
        testIDPrefix="waitlist-leave-ask"
        title={asking ? words.title(childName, asking.divisionName) : ""}
        message={words.message}
        confirmLabel={words.confirm}
        cancelLabel={ENTRY.cancel}
        destructive
        confirmDisabled={leave.isPending}
        error={leave.error ? describeError(leave.error).message : null}
        onConfirm={() => asking && !leave.isPending && leave.mutate(asking.entryId)}
        onCancel={() => {
          const id = asking?.entryId;
          setAsking(null);
          if (id) focusNode(refs.get(id)?.current);
        }}
      />
    </>
  );
}
