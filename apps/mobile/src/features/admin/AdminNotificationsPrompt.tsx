import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { ADULT_KEYS, setAdultSecure } from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { isPushAvailable, recordAdminNoticesConsent } from "@/push/registration";
import { Banner, Button, Heading, Screen, Text } from "@/ui";

/** Remember on this phone that this adult has answered, yes or no (asked once, FR-020). */
async function markAnswered(): Promise<void> {
  const adult = await currentAdultId();
  if (adult) await setAdultSecure(ADULT_KEYS.adminPushPromptAnswered, adult, "true");
}

/**
 * Admin notifications pre-prompt (FR-020, Principle VII; the 001 explanation-screen pattern): says what is sent
 * before the phone's own permission is asked, then records the answer under its own purpose (`admin_notices`).
 * Shown once per adult. Focus: the heading.
 */
export function AdminNotificationsPrompt({
  onDone,
  root = true,
}: {
  onDone: () => void;
  root?: boolean;
}) {
  const headingRef = useRef(null);
  useInitialFocus(headingRef);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const available = isPushAvailable();

  const finish = async () => {
    await markAnswered();
    onDone();
  };

  const allow = async () => {
    setFailed(false);
    setBusy(true);
    try {
      await recordAdminNoticesConsent(true); // an OS "no" is recorded as the user's no and returns false
    } catch {
      setBusy(false);
      setFailed(true);
      return;
    }
    setBusy(false);
    await finish();
  };

  const later = async () => {
    if (available) {
      try {
        await recordAdminNoticesConsent(false);
      } catch {
        // No record means no push, which is what "no" asks for.
      }
    }
    await finish();
  };

  return (
    <Screen scroll testID="admin-push">
      {root ? <StatusBarSpacer /> : null}
      <Heading ref={headingRef} testID="admin-push-heading" level="display">
        Get admin updates on this phone?
      </Heading>
      <Text variant="body">
        {available
          ? "We'll tell you when admins are invited, join, leave, or change their second sign-in step, and when there's a new message in a team chat you've posted in. Notifications never include names. They only say there's an update, and you open the app to read it. You can change this any time in Account."
          : "Notifications aren't available in this build. Admin updates still appear in Activity (the bell on Home)."}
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
          testID="admin-push-allow"
        />
      ) : null}
      <Button
        label={available ? "Not now" : "Continue"}
        variant="secondary"
        onPress={() => void later()}
        testID="admin-push-later"
      />
    </Screen>
  );
}
