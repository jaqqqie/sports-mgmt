import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { finalRoute, markOnboarded } from "@/onboarding/next";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { useNoBack } from "@/onboarding/useNoBack";
import { enablePush, isPushAvailable, recordPushDeclined } from "@/push/registration";
import { Banner, Button, Heading, Screen, Text } from "@/ui";

/**
 * Notifications pre-prompt (FR-034, FR-024): says what will be sent before the phone's own permission is
 * asked. "Allow" asks the OS and, if it agrees, registers this phone with the consent wording version
 * (the yes). "Not now" never asks the OS and records the no. Both end the first-sign-in prompts and open
 * Kids. A `personal` build has no push and only offers to continue. Focus: the heading; no Back.
 */
export default function Notifications() {
  const router = useRouter();
  const headingRef = useRef(null);
  useInitialFocus(headingRef);
  const { allowLeaving } = useNoBack();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const available = isPushAvailable();

  const finish = async () => {
    await markOnboarded();
    allowLeaving();
    router.replace(await finalRoute());
  };

  const allow = async () => {
    setFailed(false);
    setBusy(true);
    const result = await enablePush();
    setBusy(false);
    // Only a failed registration stays so the user can retry. An OS "no" after our "Allow" is the user's no:
    // record it like "Not now" (FR-034) and move on.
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
    await finish();
  };

  const skip = async () => {
    if (available) {
      try {
        await recordPushDeclined();
      } catch {
        // No record means no push, which is what "no" asks for; nothing to tell the user.
      }
    }
    await finish();
  };

  return (
    <Screen scroll>
      <StatusBarSpacer />
      <Heading ref={headingRef} testID="notifications-heading" level="display">
        Get notified about updates
      </Heading>
      <Text testID="notifications-explanation" variant="body">
        {available
          ? "We'll send a notification when something changes for one of your children, like a new guardian or an edit to their details. Notifications never include names or dates of birth. They only say there's an update, and you open the app to read it. You can turn them off any time in Account."
          : "Notifications aren't available in this build. Updates still appear in the Activity tab, which never includes more than you can already see."}
      </Text>
      {failed ? (
        <Banner
          kind="error"
          message="We couldn't turn on notifications. Check your connection and try again."
          onRetry={() => void allow()}
        />
      ) : null}
      {available ? (
        <Button
          label="Allow notifications"
          onPress={() => void allow()}
          loading={busy}
          testID="notifications-allow"
        />
      ) : null}
      <Button
        label={available ? "Not now" : "Continue"}
        variant="secondary"
        onPress={() => void skip()}
        testID="notifications-skip"
      />
    </Screen>
  );
}
