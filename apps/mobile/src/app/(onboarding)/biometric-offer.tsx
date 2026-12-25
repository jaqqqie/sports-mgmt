import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { promptBiometrics, setBiometricEnabled } from "@/lock/biometrics";
import { useLockControls } from "@/lock/controls";
import { anchored, firstPushPromptRoute } from "@/onboarding/next";
import { useNoBack } from "@/onboarding/useNoBack";
import { Button, Heading, Screen, Text } from "@/ui";

const UNAVAILABLE = new Set(["not_enrolled", "not_available", "passcode_not_set", "lockout"]);

/**
 * Biometric offer (US1-3, FR-003): shown on the first sign-in on each phone when biometrics are enrolled and
 * unlock is off. Turning it on needs one successful check; "Not now" asks for nothing. Either way the flow
 * goes on to the notifications pre-prompt. Focus: the heading; no Back.
 */
export default function BiometricOffer() {
  const router = useRouter();
  const headingRef = useRef(null);
  useInitialFocus(headingRef);
  const { allowLeaving } = useNoBack();
  const lock = useLockControls();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 057: the notifications question, unless the alerts switch was left off on create account.
  const leaving = useRef(false);
  const next = async () => {
    if (leaving.current) return; // a second tap must not ask the route again: the first one used up the choice
    leaving.current = true;
    let route: Awaited<ReturnType<typeof firstPushPromptRoute>> = "/(onboarding)/notifications";
    try {
      route = await firstPushPromptRoute();
    } catch {
      // The phone's storage failed: the question is always a safe next step, and it ends the prompts itself.
    }
    allowLeaving();
    router.replace(route, anchored(route) ? { withAnchor: true } : undefined);
  };

  const enable = async () => {
    setError(null);
    setBusy(true);
    const result = await promptBiometrics();
    setBusy(false);
    if (!result.success) {
      setError(
        UNAVAILABLE.has(result.error)
          ? "Face ID or fingerprint isn't set up on this phone. You can turn this on later in Account."
          : "That didn't work. Try again, or choose Not now.",
      );
      return;
    }
    await setBiometricEnabled(true);
    lock.enabled();
    await next();
  };

  return (
    <Screen scroll headerless>
      <Heading ref={headingRef} testID="biometric-offer-heading" level="display">
        Unlock with Face ID or fingerprint
      </Heading>
      <Text variant="body">
        Your children's details stay hidden until you unlock. The app asks again after it has been
        closed or in the background for more than 5 minutes. You still sign in with your email, and
        you can turn this off in Account.
      </Text>
      {error ? (
        <Text
          testID="biometric-offer-error"
          variant="body"
          tone="danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : null}
      <Button
        label="Turn on"
        onPress={() => void enable()}
        loading={busy}
        testID="biometric-offer-enable"
      />
      <Button
        label="Not now"
        variant="secondary"
        onPress={() => void next()}
        testID="biometric-offer-skip"
      />
    </Screen>
  );
}
