import type { Approval } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError } from "@/features/common/errors";
import { Button, Card, StatusLabel, Text, TextField } from "@/ui";
import { type Owner, startApi } from "./startApi";
import { APPROVAL, START_ERRORS } from "./wording";

/**
 * 051 A7, A8: our check of a club or league, on its page, for who may act: waiting (with its league, for a club) or declined with
 * the reason. The name can be corrected until approved, and a declined one sent again. Nothing once approved.
 */
export function ApprovalCard({
  kind,
  id,
  name,
  approval,
  canManage,
}: {
  kind: Owner;
  id: string;
  name: string;
  approval: Approval | undefined;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  /** The name being corrected; null: the field is closed. */
  const [draft, setDraft] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  const reread = () => {
    const detail = kind === "org" ? queryKeys.org(id) : queryKeys.league(id);
    const list = kind === "org" ? queryKeys.adminOrgs : queryKeys.adminLeagues;
    void queryClient.invalidateQueries({ queryKey: list });
    return queryClient.invalidateQueries({ queryKey: detail, exact: true });
  };
  const act = useMutation({
    mutationFn: ({ again, value }: { again: boolean; value: string }) =>
      again ? startApi.sendAgain(kind, id, value) : startApi.rename(kind, id, value),
    onSuccess: async () => {
      await reread();
      setDraft(null);
    },
    // Someone approved it, or decided again, meanwhile: show what it is now.
    onError: () => void reread(),
  });

  const approved = approval === undefined || approval.state === "approved";
  if (!canManage || (approved && !isApiError(act.error, "already_approved"))) return null;
  const declined = approval?.state === "declined";

  const run = (again: boolean) => {
    const value = (draft ?? name).trim();
    if (!value) {
      setNameError("Enter a name.");
      return;
    }
    act.mutate({ again, value });
  };

  return (
    <Card testID="approval-card">
      {approved ? null : (
        <>
          <StatusLabel
            testID="approval-state"
            tone={declined ? "danger" : "warning"}
            text={
              declined
                ? APPROVAL.declined
                : approval.state === "with_league"
                  ? APPROVAL.withLeague
                  : APPROVAL.waiting
            }
          />
          {declined && approval.reason ? (
            <Text testID="approval-reason">{APPROVAL.reason(approval.reason)}</Text>
          ) : null}
          <Text tone="muted">{APPROVAL.opens}</Text>
          {draft === null ? (
            <Button
              variant="secondary"
              label={APPROVAL.correct}
              testID="approval-correct"
              onPress={() => setDraft(name)}
            />
          ) : (
            <>
              <TextField
                testID="approval-name"
                label={APPROVAL.name}
                value={draft}
                onChangeText={(t) => {
                  setDraft(t);
                  setNameError(undefined);
                }}
                error={nameError}
                maxLength={100}
                autoCapitalize="words"
              />
              <Button
                variant="secondary"
                label={APPROVAL.save}
                testID="approval-save"
                disabled={act.isPending}
                onPress={() => run(false)}
              />
            </>
          )}
          {declined ? (
            <Button
              label={APPROVAL.sendAgain}
              testID="approval-send-again"
              loading={act.isPending}
              onPress={() => run(true)}
            />
          ) : null}
        </>
      )}
      <ActionError error={act.error} testID="approval-error" byCode={START_ERRORS} />
    </Card>
  );
}
