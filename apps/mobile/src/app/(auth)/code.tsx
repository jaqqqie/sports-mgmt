import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { announce } from "@/a11y/announce";
import { focusNode, useInitialFocus } from "@/a11y/focus";
import { requestCode, routeAfterSignIn, verifyCode } from "@/auth/sign-in";
import { RATE_LIMITED_MESSAGE } from "@/features/common/errors";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Banner, Button, Heading, Screen, Text, TextField } from "@/ui";

/** `max_frequency` on the email provider: a new code can be requested this long after the last one. */
const RESEND_AFTER_MS = 60_000;
const BAD_CODE = "That code is wrong or has expired.";

/**
 * Enter code (FR-001, FR-002). The user presses Sign in (no auto-submit, so an autofilled code can be
 * checked). Wrong and expired codes get one message because Supabase answers them the same way. Focus: the
 * code field, with one-time-code autofill.
 */
export default function Code() {
  const { email = "" } = useLocalSearchParams<{ email: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const inputRef = useRef(null);
  useInitialFocus(inputRef, { keyboard: true });

  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState<null | "verify" | "send">(null);
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());

  const remaining = Math.max(0, Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000));
  useEffect(() => {
    if (remaining === 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [remaining]);

  const submit = useCallback(async () => {
    setOffline(null);
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code from the email.");
      return;
    }
    setError(null);
    setBusy(true);
    const failure = await verifyCode(email, code);
    if (failure === null) {
      const next = await routeAfterSignIn(queryClient);
      setBusy(false);
      router.replace(next);
      return;
    }
    setBusy(false);
    if (failure === "network") {
      setOffline("verify");
      return;
    }
    setError(failure === "rate_limited" ? RATE_LIMITED_MESSAGE : BAD_CODE);
    if (failure !== "rate_limited") {
      setCode("");
      focusNode(inputRef.current, { keyboard: true });
    }
  }, [code, email, queryClient, router]);

  const resend = useCallback(async () => {
    setOffline(null);
    setBusy(true);
    const failure = await requestCode(email);
    setBusy(false);
    if (failure === null) {
      setError(null);
      setCode("");
      setSentAt(Date.now());
      setNow(Date.now());
      announce("A new code is on its way.");
      focusNode(inputRef.current, { keyboard: true });
    } else if (failure === "network") {
      setOffline("send");
    } else {
      setError(
        failure === "rate_limited"
          ? "Too many codes requested. Wait a few minutes, then try again."
          : "We couldn't send a new code. Try again.",
      );
    }
  }, [email]);

  return (
    <Screen scroll keyboardPersistTaps>
      <StatusBarSpacer />
      <Heading level="display">Enter your code</Heading>
      <Text
        variant="body"
        tone="muted"
      >{`We sent a 6-digit code to ${email}. It works once and expires in 10 minutes. You can also tap the link in that email on this phone.`}</Text>
      <TextField
        ref={inputRef}
        testID="code-input"
        label="6-digit code"
        value={code}
        onChangeText={(text) => setCode(text.replace(/\D/g, "").slice(0, 6))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={6}
        autoCorrect={false}
      />
      {error ? (
        <Text
          testID="code-error"
          variant="caption"
          tone="danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : null}
      {offline ? (
        <Banner
          kind="offline"
          message="You're offline. Check your connection."
          onRetry={() => void (offline === "send" ? resend() : submit())}
        />
      ) : null}
      <Button label="Sign in" onPress={() => void submit()} loading={busy} testID="code-submit" />
      <Button
        label="Send a new code"
        variant="secondary"
        onPress={() => void resend()}
        disabled={remaining > 0 || busy}
        {...(remaining > 0 ? { accessibilityHint: `Available in ${remaining} seconds` } : null)}
        testID="code-resend"
      />
      {remaining > 0 ? (
        <Text
          variant="caption"
          tone="muted"
        >{`You can ask for a new code in ${remaining} s.`}</Text>
      ) : null}
    </Screen>
  );
}
