import { type EventDetail, REASON_TEXT_MAX } from "@sm/contracts";
import { eventLine, scheduleNoticeSentence } from "@sm/domain";
import { useMutation } from "@tanstack/react-query";
import { type ComponentRef, useRef, useState } from "react";
import { Modal, ScrollView, View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { ActionError, AlertText } from "@/features/common/errors";
import { Button, Heading, makeStyles, RadioGroup, RadioOption, Text, TextField } from "@/ui";
import { type CancelEventRequest, type Scope, scheduleApi } from "./scheduleApi";
import { CANCEL_SHEET } from "./wording";

const useStyles = makeStyles((t) => ({
  overlay: { flex: 1, backgroundColor: t.color.overlay, justifyContent: "flex-end" as const },
  sheet: {
    maxHeight: "90%" as const,
    backgroundColor: t.color.surface,
    borderTopLeftRadius: t.radius.md,
    borderTopRightRadius: t.radius.md,
    alignSelf: "center" as const,
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
  },
  content: { padding: t.space.lg, gap: t.space.md },
  notice: {
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    padding: t.space.md,
  },
  actions: { gap: t.space.sm },
}));

type Reason = CancelEventRequest["reason"];
const REASONS: readonly Reason[] = ["weather", "lightning", "heat", "field_closed", "other"];

/**
 * Whether an error is the event page's to show (a conflict, an ended or cancelled event, an archived team or season, a deleted event, or
 * lost access) rather than the sheet's: the sheet closes and the page says it.
 */
export const isPageError = (error: unknown): boolean =>
  isApiError(error) &&
  (error.status === 404 ||
    [
      "edit_conflict",
      "event_ended",
      "event_cancelled",
      "season_archived",
      "team_archived",
      "gone",
    ].includes(error.code));

/**
 * The cancel sheet (US3-3, US3-4, FR-006, FR-012, FR-013, FR-015; SC-006): an in-screen sheet over the event page, not a route. It asks
 * "Cancel Tuesday's practice?", the reason (Other adds a typed one, up to 60), says who is told (the server's `audience`: "the families
 * of 5 players and 2 coaches"), shows the notice as guardians will read it (the same `@sm/domain` sentence the notice list uses) and
 * the "Urgent: it's within 24 hours" line when the server says `withinDay`. A reason is required. Focus: the question; Keep it
 * closes the sheet and the page puts focus back on Cancel event.
 */
export function CancelSheet({
  scope,
  detail,
  version,
  onKeep,
  onCancelled,
  onRefused,
}: {
  scope: Scope;
  detail: EventDetail;
  /** The version the page loaded. */
  version: number;
  onKeep: () => void;
  onCancelled: () => void;
  /** An error the event page shows (see `isPageError`). */
  onRefused: (error: unknown) => void;
}) {
  const styles = useStyles();
  const e = detail.event;
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useInitialFocus(titleRef);
  const [reason, setReason] = useState<Reason | null>(null);
  const [text, setText] = useState("");
  const [missing, setMissing] = useState<"reason" | "text" | null>(null);
  const typed = text.trim();

  const send = useMutation({
    mutationFn: (body: CancelEventRequest) => scheduleApi.cancel(scope, e.id, body),
    onSuccess: onCancelled,
    onError: (error) => {
      if (isPageError(error)) onRefused(error);
    },
  });

  const submit = () => {
    if (reason === null) return setMissing("reason");
    if (reason === "other" && typed === "") return setMissing("text");
    setMissing(null);
    send.mutate({
      expectedVersion: version,
      reason,
      reasonText: reason === "other" ? typed : null,
    });
  };

  const actor = detail.noticeActor;
  const previewReady = reason !== null && (reason !== "other" || typed !== "");
  const kind = e.kind;
  return (
    <Modal transparent animationType="slide" visible onRequestClose={onKeep}>
      <View style={styles.overlay} accessibilityViewIsModal>
        <View style={styles.sheet} testID="cancel-sheet">
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Heading ref={titleRef} level="heading" testID="cancel-sheet-title">
              {CANCEL_SHEET.title(e.date, kind)}
            </Heading>
            <Text testID="cancel-sheet-event">{eventLine(e)}</Text>
            <RadioGroup label={CANCEL_SHEET.reasonField}>
              {REASONS.map((r) => (
                <RadioOption
                  key={r}
                  label={CANCEL_SHEET.reasonLabels[r]}
                  selected={reason === r}
                  onPress={() => {
                    setReason(r);
                    setMissing(null);
                  }}
                  testID={`cancel-sheet-reason-${r}`}
                />
              ))}
            </RadioGroup>
            {missing === "reason" ? (
              <AlertText message={CANCEL_SHEET.pickReason} testID="cancel-sheet-reason-error" />
            ) : null}
            {reason === "other" ? (
              <TextField
                label={CANCEL_SHEET.reasonField}
                value={text}
                onChangeText={(t) => {
                  setText(t);
                  setMissing(null);
                }}
                maxLength={REASON_TEXT_MAX}
                error={missing === "text" ? CANCEL_SHEET.enterReason : undefined}
                errorInLabel
                testID="cancel-sheet-reason-text"
              />
            ) : null}
            {detail.audience ? (
              <Text testID="cancel-sheet-audience">
                {CANCEL_SHEET.audience(detail.audience.playerCount, detail.audience.coachCount)}
              </Text>
            ) : null}
            {previewReady ? (
              <View style={styles.notice}>
                <Text testID="cancel-sheet-notice">
                  {scheduleNoticeSentence("schedule_event_cancelled", {
                    orgName: detail.org.name,
                    ...(actor ? { actorName: actor.name, actorRoleLabel: actor.roleLabel } : null),
                    teamName: detail.team.name,
                    eventKind: kind,
                    eventDate: e.date,
                    startTime: e.startTime,
                    cancelReason: reason,
                    ...(reason === "other" ? { cancelReasonText: typed } : null),
                  })}
                </Text>
              </View>
            ) : null}
            {detail.withinDay ? (
              <Text variant="label" testID="cancel-sheet-urgent">
                {CANCEL_SHEET.urgent}
              </Text>
            ) : null}
            <ActionError error={send.error} testID="cancel-sheet-error" onRetry={submit} />
            <View style={styles.actions}>
              <Button
                variant="danger"
                label={CANCEL_SHEET.confirm(kind)}
                testID="cancel-sheet-confirm"
                loading={send.isPending}
                onPress={submit}
              />
              <Button
                variant="secondary"
                label={CANCEL_SHEET.keep}
                testID="cancel-sheet-keep"
                onPress={onKeep}
              />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
