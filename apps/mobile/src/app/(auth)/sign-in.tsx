import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { requestCode } from "@/auth/sign-in";
import { clearAccountDraft } from "@/onboarding/accountDraft";
import {
  Banner,
  Button,
  Heading,
  OnboardingThemeProvider,
  Screen,
  Tappable,
  Text,
  TextField,
} from "@/ui";
import {
  AppleMark,
  BrandLogo,
  GoogleMark,
  LegalLinks,
  LegalSheet,
  OnboardingFonts,
  PasswordField,
} from "@/ui/Onboarding";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Sign in (email): a 6-digit code or a magic link, no password (FR-001). Focus: the email field. */
export default function SignIn() {
  const router = useRouter();
  const emailRef = useRef(null);
  useInitialFocus(emailRef, { keyboard: true });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [legal, setLegal] = useState<"terms" | "privacy" | null>(null);

  const submit = async () => {
    const address = email.trim();
    setOffline(false);
    setNotice(null);
    if (!EMAIL.test(address)) {
      setError("Enter your email address, like name@example.com.");
      return;
    }
    setError(null);
    setBusy(true);
    // 055: signing in from here is not create account: anything typed there earlier is dropped.
    clearAccountDraft();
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
    <OnboardingThemeProvider>
      <OnboardingFonts>
        <Screen scroll keyboardPersistTaps headerless>
          <View style={{ alignItems: "center", gap: 0 }}>
            <BrandLogo />
            <Text variant="caption" tone="accent" align="center">
              WELCOME TO
            </Text>
            <Heading level="display" align="center">
              SIDELINE360
            </Heading>
            <Text variant="body" tone="muted" align="center">
              One family account for every season, team, and sport.
            </Text>
          </View>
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
            returnKeyType="next"
          />
          <PasswordField
            testID="sign-in-password"
            label="Password"
            value={password}
            onChangeText={setPassword}
            autoComplete="password"
          />
          <Tappable
            label="Forgot password?"
            role="link"
            testID="sign-in-forgot"
            onPress={() =>
              setNotice(
                "Sideline360 signs you in with a code sent to your email. There is no password to reset.",
              )
            }
          >
            <Text variant="caption" tone="accent" align="center">
              Forgot password?
            </Text>
          </Tappable>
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
          {notice ? (
            <Text testID="sign-in-notice" variant="caption" tone="muted">
              {notice}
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
            label="Sign In"
            onPress={() => void submit()}
            loading={busy}
            testID="sign-in-submit"
          />
          <Text variant="caption" tone="muted" align="center">
            or
          </Text>
          <Button
            label="Continue with Apple"
            variant="apple"
            leading={<AppleMark />}
            testID="sign-in-apple"
            onPress={() => setNotice("Coming soon. Sign in with your email for now.")}
          />
          <Button
            label="Sign in with Google"
            variant="google"
            leading={<GoogleMark />}
            testID="sign-in-google"
            onPress={() => setNotice("Coming soon. Sign in with your email for now.")}
          />
          <Button
            label="New here? Create Family Account"
            variant="secondary"
            testID="sign-in-create"
            onPress={() => router.push("/(auth)/create-account")}
          />
          <LegalLinks
            prefix="By continuing you agree to the Sideline360 "
            suffix="."
            onOpen={setLegal}
          />
          <LegalSheet doc={legal} onClose={() => setLegal(null)} />
        </Screen>
      </OnboardingFonts>
    </OnboardingThemeProvider>
  );
}
