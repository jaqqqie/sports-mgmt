import { FEE_NOTE_MAX, type RegistrationPayment } from "@sm/contracts";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { Sheet } from "@/features/chat/Sheet";
import { ActionError } from "@/features/common/errors";
import { Button, Heading, RadioGroup, RadioOption, TextField } from "@/ui";
import { MARK_PAID } from "./adminWording";
import { feesApi } from "./feesApi";

type Method = "cash" | "cheque";

/**
 * Mark as paid (A4; US1 AS17): Cash or Cheque (nothing chosen yet, so a cheque is never recorded as cash by default) and an optional
 * note (trimmed; empty is sent as null). Focus starts on the heading. `409 fee_already_paid` / `fee_already_marked` / `season_archived`
 * and `410 gone` mean the page is stale: `onStale` closes the sheet and refetches. Anything else (403 mfa_required, 404) is `onFailure`.
 */
export function MarkPaidSheet({
  orgId,
  seasonId,
  registrationId,
  onMarked,
  onStale,
  onCancel,
  onFailure,
}: {
  orgId: string;
  seasonId: string;
  registrationId: string;
  onMarked: (payment: RegistrationPayment) => void;
  onStale: () => void;
  onCancel: () => void;
  onFailure: (error: unknown) => void;
}) {
  const [method, setMethod] = useState<Method | null>(null);
  const [note, setNote] = useState("");
  const headingRef = useRef(null);
  useInitialFocus(headingRef);

  const stale = (error: unknown): boolean =>
    isApiError(error, "fee_already_paid") ||
    isApiError(error, "fee_already_marked") ||
    isApiError(error, "season_archived") ||
    isApiError(error, "gone");
  const mark = useMutation({
    mutationFn: (chosen: Method) => {
      const trimmed = note.trim();
      return feesApi.mark(orgId, seasonId, registrationId, {
        method: chosen,
        note: trimmed === "" ? null : trimmed,
      });
    },
    onSuccess: (payment) => onMarked(payment),
    onError: (error) => {
      if (stale(error)) onStale();
      else onFailure(error);
    },
  });

  return (
    <Sheet testID="mark-paid-sheet" onClose={onCancel}>
      <Heading ref={headingRef} level="heading" testID="mark-paid-heading">
        {MARK_PAID.heading}
      </Heading>
      <RadioGroup label={MARK_PAID.method} testID="mark-paid-method">
        <RadioOption
          testID="mark-paid-cash"
          label={MARK_PAID.cash}
          selected={method === "cash"}
          onPress={() => setMethod("cash")}
        />
        <RadioOption
          testID="mark-paid-cheque"
          label={MARK_PAID.cheque}
          selected={method === "cheque"}
          onPress={() => setMethod("cheque")}
        />
      </RadioGroup>
      <TextField
        label={MARK_PAID.note}
        value={note}
        onChangeText={setNote}
        maxLength={FEE_NOTE_MAX}
        testID="mark-paid-note"
      />
      <ActionError
        error={mark.error && !stale(mark.error) ? mark.error : null}
        testID="mark-paid-error"
      />
      <Button
        label={MARK_PAID.submit}
        onPress={() => method && mark.mutate(method)}
        disabled={method === null}
        loading={mark.isPending}
        testID="mark-paid-submit"
      />
      <Button
        variant="secondary"
        label={MARK_PAID.cancel}
        onPress={onCancel}
        testID="mark-paid-cancel"
      />
    </Sheet>
  );
}
