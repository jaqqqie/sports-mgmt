import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { requestCode } from "@/auth/sign-in";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Banner, Button, Heading, Screen, Text, TextField } from "@/ui";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Sign in (email): a 6-digit code or a magic link, no password (FR-001). Focus: the email field. */
export default function SignIn() {
  const router = useRouter();
  const emailRef = useRef(null);
  useInitialFocus(emailRef, { keyboard: true });
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const address = email.trim();
    setOffline(false);
    if (!EMAIL.test(address)) {
      setError("Enter your email address, like name@example.com.");
      return;
    }
    setError(null);
    setBusy(true);
    const failure = await requestCode(address);
    setBusy(false);
    if (failure === null) {
      router.push({ pathname: "/(auth)/code", params: { email: address } });
    } else if (failure === "network") {
      setOffline(true);
    } else if (failure === "rate_limited") {
      setError("Too many codes requested. Wait a few minutes, then try again.");
    } else {
      setError("We couldn't send a code. Check the address and try again.");
    }
  };

  return (
    <Screen scroll keyboardPersistTaps>
      <StatusBarSpacer />
      <Heading level="display">Sign in</Heading>
      <Text variant="body" tone="muted">
        Enter your email. We'll send you a 6-digit code, or a link you can tap on this phone.
        There's no password.
      </Text>
      <TextField
        ref={emailRef}
        testID="sign-in-email"
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={() => void submit()}
      />
      {error ? (
        <Text
          testID="sign-in-error"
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
          onRetry={() => void submit()}
        />
      ) : null}
      <Button
        label="Send code"
        onPress={() => void submit()}
        loading={busy}
        testID="sign-in-submit"
      />
    </Screen>
  );
}
