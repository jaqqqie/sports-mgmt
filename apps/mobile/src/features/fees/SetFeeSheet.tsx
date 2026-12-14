import type { SeasonFees } from "@sm/contracts";
import { parseMoneyInput } from "@sm/domain";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { type ApiConflict, isApiError } from "@/api/client";
import { Sheet } from "@/features/chat/Sheet";
import { ActionError, AlertText } from "@/features/common/errors";
import { Button, Text, TextField } from "@/ui";
import { SET_FEE } from "./adminWording";
import { feesApi } from "./feesApi";

/** The field's starting text: "150" for whole dollars, "150.50" otherwise, empty for no fee. */
const startText = (cents: number | null): string =>
  cents === null ? "" : cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);

/**
 * The Set fee sheet (A2; FR-001, FR-002, Changed after approval 7): one field, "Season fee", with the help text that says what families
 * pay. The text goes through `parseMoneyInput` (string arithmetic, never floating point): clearing the field and saving means no fee.
 * The request carries the version the card was read at; `409 edit_conflict` closes the sheet with who changed it (`onConflict`, the card
 * shows 014's conflict line and refetches), `409 season_archived` closes it and refetches. Focus starts on the field.
 */
export function SetFeeSheet({
  orgId,
  seasonId,
  orgName,
  fees,
  onSaved,
  onConflict,
  onStale,
  onCancel,
  onFailure,
}: {
  orgId: string;
  seasonId: string;
  orgName: string;
  fees: SeasonFees;
  /** Saved: the card as it is now. */
  onSaved: (fees: SeasonFees) => void;
  onConflict: (conflict: Pick<ApiConflict, "changedBy" | "changedAt"> | null) => void;
  /** The card is stale in a way that has no message of its own (the season was archived): refetch it. */
  onStale: () => void;
  onCancel: () => void;
  /** 403 mfa_required, 404, 410: the admin pages' own handling. */
  onFailure: (error: unknown) => void;
}) {
  const [text, setText] = useState(startText(fees.fee?.amountCents ?? null));
  const [invalid, setInvalid] = useState(false);
  const inputRef = useRef(null);
  useInitialFocus(inputRef, { keyboard: true });

  const save = useMutation({
    mutationFn: (amountCents: number | null) =>
      feesApi.setFee(orgId, seasonId, {
        expectedVersion: fees.fee?.version ?? null,
        amountCents,
      }),
    onSuccess: (saved) => onSaved(saved),
    onError: (error) => {
      if (isApiError(error, "edit_conflict")) onConflict(error.conflict ?? null);
      else if (isApiError(error, "validation_failed") && error.fields?.amountCents)
        setInvalid(true);
      else if (isApiError(error, "season_archived")) onStale();
      else onFailure(error);
    },
  });

  const submit = () => {
    const parsed = parseMoneyInput(text);
    if (!parsed.ok) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    save.mutate(parsed.cents);
  };
  const failure =
    save.error &&
    !isApiError(save.error, "edit_conflict") &&
    !isApiError(save.error, "validation_failed") &&
    !isApiError(save.error, "season_archived")
      ? save.error
      : null;

  return (
    <Sheet testID="set-fee-sheet" onClose={onCancel}>
      <TextField
        ref={inputRef}
        label={SET_FEE.label}
        value={text}
        onChangeText={(next) => {
          setText(next);
          setInvalid(false);
        }}
        keyboardType="decimal-pad"
        autoCorrect={false}
        testID="set-fee-input"
      />
      <Text tone="muted" variant="caption" testID="set-fee-help">
        {SET_FEE.help(orgName)}
      </Text>
      {invalid ? <AlertText message={SET_FEE.invalid} testID="set-fee-error" /> : null}
      <ActionError error={failure} testID="set-fee-failure" />
      <Button
        label={SET_FEE.save}
        onPress={submit}
        loading={save.isPending}
        testID="set-fee-save"
      />
      <Button
        variant="secondary"
        label={SET_FEE.cancel}
        onPress={onCancel}
        testID="set-fee-cancel"
      />
    </Sheet>
  );
}
