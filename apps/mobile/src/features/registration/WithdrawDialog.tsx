import type { ChildRegistration } from "@sm/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { isApiError } from "@/api/client";
import { ActionError, AlertText } from "@/features/common/errors";
import { ConfirmDialog } from "@/ui";
import { registrationApi } from "./registrationApi";
import { SEASONS } from "./wording";

/**
 * "Withdraw <child> from <season>?" (US3-1, US3-2; FR-017): "The other guardians are told." Confirming sends the withdrawal and
 * `onDone` refetches. A refusal because the season has started says "<season> has started. To withdraw, ask <org>." and refetches
 * (the card then offers no Withdraw); an already-ended registration (410) just refetches. The dialog closes on any failure.
 */
export function WithdrawDialog({
  childId,
  childName,
  item,
  onCancel,
  onDone,
  onChanged,
}: {
  childId: string;
  childName: string;
  /** The registration being asked about, or null (closed). */
  item: ChildRegistration | null;
  onCancel: () => void;
  onDone: () => void | Promise<void>;
  /** The card is stale (refused or already ended): refetch it. */
  onChanged: () => void;
}) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const withdraw = useMutation({
    mutationFn: (target: ChildRegistration) => registrationApi.withdraw(childId, target.id),
    onMutate: () => setRefusal(null),
    onSuccess: () => onDone(),
    onError: (error, target) => {
      onCancel();
      if (isApiError(error, "season_started")) {
        setRefusal(SEASONS.started(target.seasonName, target.orgName));
        onChanged();
      } else if (isApiError(error, "gone")) onChanged();
    },
  });
  const failure =
    withdraw.error &&
    !isApiError(withdraw.error, "season_started") &&
    !isApiError(withdraw.error, "gone")
      ? withdraw.error
      : null;
  return (
    <>
      <ConfirmDialog
        visible={item !== null}
        testIDPrefix="withdraw"
        title={item ? SEASONS.confirm.title(childName, item.seasonName) : ""}
        message={SEASONS.confirm.message}
        confirmLabel={SEASONS.confirm.confirm}
        cancelLabel="Cancel"
        destructive
        onConfirm={() => item && withdraw.mutate(item)}
        onCancel={() => {
          withdraw.reset();
          onCancel();
        }}
      />
      {refusal ? <AlertText message={refusal} testID="child-season-error" /> : null}
      <ActionError error={failure} testID="child-season-error" />
    </>
  );
}
