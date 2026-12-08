import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { AlertText } from "@/features/common/errors";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { GUARDIAN_NOTICES_PROMPT } from "@/push/consentWording";
import { enablePush, recordPushDeclined } from "@/push/registration";
import { Button, Heading, Screen, Text } from "@/ui";
import { GUARDIAN_PROMPT } from "./wording";

/**
 * The guardian push ask on the Chat tab (spec FR-017, research R7): the same text and version as the onboarding ask
 * (`GUARDIAN_NOTICES_PROMPT`, owned by the consent wording module and never copied here). "Allow notifications" asks the phone and
 * registers it under `push.guardian_notices.v2`; "Not now" never asks the phone and records a no under the same version (gate Q3). An OS
 * refusal after "Allow" is the person's no and is recorded the same way. A failed registration stays here so the person can retry.
 * Focus: the heading.
 */
export function GuardianChatPrompt({ onDone }: { onDone: () => void }) {
  const headingRef = useRef(null);
  useInitialFocus(headingRef);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const allow = async () => {
    setFailed(false);
    setBusy(true);
    const result = await enablePush();
    setBusy(false);
    if (!result.ok && result.reason === "failed") {
      setFailed(true);
      return;
    }
    if (!result.ok && result.reason === "denied") {
      try {
        await recordPushDeclined();
      } catch {
        // No record means no push, which is what "no" asks for.
      }
    }
    onDone();
  };

  const notNow = async () => {
    try {
      await recordPushDeclined();
    } catch {
      // No record means no push, which is what "no" asks for.
    }
    onDone();
  };

  return (
    <Screen scroll testID="chat-guardian-prompt">
      <StatusBarSpacer />
      <Heading ref={headingRef} level="display" testID="chat-guardian-heading">
        {GUARDIAN_PROMPT.heading}
      </Heading>
      <Text variant="body">{GUARDIAN_NOTICES_PROMPT.body}</Text>
      {failed ? <AlertText message={GUARDIAN_PROMPT.failed} testID="chat-guardian-error" /> : null}
      <Button
        label={GUARDIAN_PROMPT.allow}
        onPress={() => void allow()}
        loading={busy}
        testID="chat-guardian-allow"
      />
      <Button
        label={GUARDIAN_PROMPT.notNow}
        variant="secondary"
        onPress={() => void notNow()}
        testID="chat-guardian-not-now"
      />
    </Screen>
  );
}
