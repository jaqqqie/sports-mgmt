import { CHAT_NOTE_MAX } from "@sm/contracts";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { AlertText } from "@/features/common/errors";
import { Button, Heading, TextField } from "@/ui";
import { chatErrorMessage } from "./errors";
import { Sheet } from "./Sheet";
import { REPORT } from "./wording";

/**
 * Report a post to the org's admins (spec US6-1, CH): the question naming the org, an optional note up to 500 characters, Report and
 * Cancel. The report id is made when the sheet opens and kept for every retry, so a retried report never reports twice (FR-007's
 * idempotency). Focus starts on the question. `onSubmit` resolves when the report was recorded and throws when it was refused or lost.
 */
export function ReportSheet({
  orgName,
  onSubmit,
  onCancel,
}: {
  orgName: string;
  onSubmit: (reportId: string, note: string | null) => Promise<void>;
  onCancel: () => void;
}) {
  const [reportId] = useState(() => randomUUID());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const questionRef = useRef(null);
  useInitialFocus(questionRef);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const trimmed = note.trim();
      await onSubmit(reportId, trimmed === "" ? null : trimmed);
    } catch (e) {
      setError(chatErrorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Sheet testID="chat-report-sheet" onClose={onCancel}>
      <Heading ref={questionRef} level="heading" testID="chat-report-question">
        {REPORT.question(orgName)}
      </Heading>
      <TextField
        label={REPORT.note}
        value={note}
        onChangeText={setNote}
        maxLength={CHAT_NOTE_MAX}
        multiline
        testID="chat-report-note"
      />
      {error ? <AlertText message={error} testID="chat-report-error" /> : null}
      <Button
        label={REPORT.confirm}
        onPress={() => void submit()}
        loading={busy}
        testID="chat-report-confirm"
      />
      <Button
        variant="secondary"
        label={REPORT.cancel}
        onPress={onCancel}
        testID="chat-report-cancel"
      />
    </Sheet>
  );
}
