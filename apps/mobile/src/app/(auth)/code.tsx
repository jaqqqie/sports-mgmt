import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Platform, View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode, useInitialFocus } from "@/a11y/focus";
import { requestCode, routeAfterSignIn, verifyCode } from "@/auth/sign-in";
import { RATE_LIMITED_MESSAGE } from "@/features/common/errors";
import {
  Banner,
  Button,
  Card,
  Heading,
  Icon,
  OnboardingThemeProvider,
  Screen,
  Tappable,
  Text,
} from "@/ui";
import {
  AccountStepper,
  AuthHeader,
  CodeBoxes,
  OnboardingFonts,
  ShieldMark,
} from "@/ui/Onboarding";

/** `max_frequency` on the email provider: a new code can be requested this long after the last one. */
const RESEND_AFTER_MS = 60_000;
const BAD_CODE = "That code is wrong or has expired.";

function countdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/**
 * Enter code (FR-001, FR-002). The user presses Verify & Continue (no auto-submit, so an autofilled
 * code can be checked). Wrong and expired codes get one message because Supabase answers them the same way.
 */
export default function Code() {
  const { email = "", from } = useLocalSearchParams<{ email: string; from?: string }>();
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
  const createPath = from === "create";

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

  const openMail = () => {
    const url = Platform.OS === "ios" ? "message://" : "mailto:";
    void Linking.openURL(url).catch(() => undefined);
  };

  return (
    <OnboardingThemeProvider>
      <OnboardingFonts>
        <Screen
          scroll
          keyboardPersistTaps
          headerless
          header={
            <AuthHeader
              title="Verify Account"
              onBack={() => router.back()}
              backTestID="code-back"
            />
          }
          footer={
            <Button
              label="Verify & Continue"
              onPress={() => void submit()}
              loading={busy}
              testID="code-submit"
              trailing={<Icon name="forward" color="onAccent" />}
            />
          }
          footerFloats={false}
        >
          {createPath ? <AccountStepper /> : null}
          <View style={{ alignItems: "center" }}>
            <ShieldMark />
            <Heading level="heading" align="center">
              CHECK YOUR EMAIL
            </Heading>
            <Text variant="body" tone="muted" align="center">
              Enter the 6-digit code we sent to
            </Text>
            <Text variant="body" align="center">
              {email}
            </Text>
          </View>
          <CodeBoxes value={code} onChange={setCode} inputRef={inputRef} />
          <Tappable
            label={remaining > 0 ? `Resend code in ${countdown(remaining)}` : "Resend code"}
            role="link"
            testID="code-resend"
            onPress={() => {
              if (remaining === 0 && !busy) void resend();
            }}
          >
            <Text variant="caption" tone="accent" align="center">
              {remaining > 0 ? `Resend code in ${countdown(remaining)}` : "Resend code"}
            </Text>
          </Tappable>
          <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center" }}>
            <Text variant="caption" tone="muted">
              Wrong email?
            </Text>
            <Tappable
              label="Change it"
              role="link"
              testID="code-change-email"
              onPress={() => router.back()}
            >
              <Text variant="caption" tone="accent">
                Change it
              </Text>
            </Tappable>
          </View>
          <Button
            label="Open Mail app"
            variant="secondary"
            testID="code-open-mail"
            leading={<Icon name="mail" tone="accent" />}
            onPress={openMail}
          />
          <Text variant="caption" tone="muted" align="center">
            Don't see it? Check your spam or promotions folder.
          </Text>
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
          <Card>
            <Text variant="caption" tone="muted">
              Verifying keeps your family's player info, documents, and payments secure.
            </Text>
          </Card>
        </Screen>
      </OnboardingFonts>
    </OnboardingThemeProvider>
  );
}
