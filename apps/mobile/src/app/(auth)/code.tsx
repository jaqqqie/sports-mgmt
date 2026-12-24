import { onboarding } from "@sm/theme";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Platform, View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode, useInitialFocus } from "@/a11y/focus";
import { requestCode, routeAfterSignIn, verifyCode } from "@/auth/sign-in";
import { RATE_LIMITED_MESSAGE } from "@/features/common/errors";
import { Banner } from "@/ui";
import {
  AccountStepper,
  AuthHeader,
  CodeBoxes,
  ForwardMark,
  LinkPress,
  OnboardingButton,
  OnboardingScreen,
  OnboardingText,
  ShieldMark,
} from "@/ui/Onboarding";

/** `max_frequency` on the email provider: a new code can be requested this long after the last one. */
const RESEND_AFTER_MS = 60_000;
const BAD_CODE = "That code is wrong or has expired.";
const o = onboarding;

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
    <OnboardingScreen
      header={
        <AuthHeader title="Verify Account" onBack={() => router.back()} backTestID="code-back" />
      }
      footer={
        <OnboardingButton
          label="Verify & Continue"
          onPress={() => void submit()}
          loading={busy}
          testID="code-submit"
          trailing={<ForwardMark />}
        />
      }
    >
      {createPath ? <AccountStepper /> : null}
      <View style={{ alignItems: "center", paddingTop: o.space.xxl, gap: o.space.sm }}>
        <ShieldMark />
        <OnboardingText look="verify" color={o.color.heading} align="center" header>
          Check your email
        </OnboardingText>
        <OnboardingText look="body" color={o.color.muted} align="center">
          Enter the 6-digit code we sent to
        </OnboardingText>
        <OnboardingText look="body" color={o.color.heading} align="center">
          {email}
        </OnboardingText>
        <View style={{ marginTop: o.space.lg, width: "100%" }}>
          <CodeBoxes value={code} onChange={setCode} inputRef={inputRef} />
        </View>
        <LinkPress
          label={remaining > 0 ? `Resend code in ${countdown(remaining)}` : "Resend code"}
          align="center"
          testID="code-resend"
          onPress={() => {
            if (remaining === 0 && !busy) void resend();
          }}
        />
        <View style={{ flexDirection: "row", alignItems: "center", gap: o.space.xs }}>
          <OnboardingText look="link" color={o.color.subtle}>
            Wrong email?
          </OnboardingText>
          <LinkPress label="Change it" testID="code-change-email" onPress={() => router.back()} />
        </View>
        <OnboardingButton
          label="Open Mail app"
          variant="outline"
          testID="code-open-mail"
          onPress={openMail}
        />
        <OnboardingText look="legal" color={o.color.subtle} align="center">
          Don't see it? Check your spam or promotions folder.
        </OnboardingText>
      </View>
      {error ? (
        <OnboardingText testID="code-error" look="legal" color={o.color.danger} alert>
          {error}
        </OnboardingText>
      ) : null}
      {offline ? (
        <Banner
          kind="offline"
          message="You're offline. Check your connection."
          onRetry={() => void (offline === "send" ? resend() : submit())}
        />
      ) : null}
      <View
        style={{
          marginTop: o.space.lg,
          padding: o.space.md,
          borderRadius: o.radius.cardIos,
          backgroundColor: o.color.noteBg,
        }}
      >
        <OnboardingText look="legal" color={o.color.muted}>
          Verifying keeps your family's player info, documents, and payments secure.
        </OnboardingText>
      </View>
    </OnboardingScreen>
  );
}
