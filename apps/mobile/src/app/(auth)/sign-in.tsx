import { onboarding } from "@sm/theme";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { requestCode } from "@/auth/sign-in";
import { Banner } from "@/ui";
import {
  AppleMark,
  BrandLogo,
  GoogleMark,
  LegalLinks,
  LegalSheet,
  LinkPress,
  OnboardingButton,
  OnboardingField,
  OnboardingScreen,
  OnboardingText,
  OrDivider,
  PasswordField,
} from "@/ui/Onboarding";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const o = onboarding;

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
    <OnboardingScreen>
      <View style={{ alignItems: "center", paddingTop: o.space.welcomeTop, gap: o.space.sm }}>
        <BrandLogo />
        <View style={{ height: o.space.logoGap }} />
        <OnboardingText look="kicker" color={o.color.primary} align="center">
          Welcome to
        </OnboardingText>
        <OnboardingText look="org" color={o.color.heading} align="center" header>
          Sideline360
        </OnboardingText>
        <OnboardingText look="subtitle" color={o.color.muted} align="center">
          One family account for every season, team, and sport.
        </OnboardingText>
      </View>
      <View style={{ gap: o.space.md, marginTop: o.space.formTop }}>
        <OnboardingField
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
        <LinkPress
          label="Forgot password?"
          testID="sign-in-forgot"
          onPress={() =>
            setNotice(
              "Sideline360 signs you in with a code sent to your email. There is no password to reset.",
            )
          }
        />
        {error ? (
          <OnboardingText testID="sign-in-error" look="legal" color={o.color.danger} alert>
            {error}
          </OnboardingText>
        ) : null}
        {notice ? (
          <OnboardingText testID="sign-in-notice" look="legal" color={o.color.muted}>
            {notice}
          </OnboardingText>
        ) : null}
        {offline ? (
          <Banner
            kind="offline"
            message="You're offline. Check your connection."
            onRetry={() => void submit()}
          />
        ) : null}
        <OnboardingButton
          label="Sign In"
          onPress={() => void submit()}
          loading={busy}
          testID="sign-in-submit"
        />
        <OrDivider />
        <OnboardingButton
          label="Continue with Apple"
          variant="apple"
          leading={<AppleMark />}
          testID="sign-in-apple"
          onPress={() =>
            setNotice("TODO: Continue with Apple is not connected. Sign in with your email.")
          }
        />
        <OnboardingButton
          label="Sign in with Google"
          variant="google"
          leading={<GoogleMark />}
          testID="sign-in-google"
          onPress={() =>
            setNotice("TODO: Sign in with Google is not connected. Sign in with your email.")
          }
        />
        <OnboardingButton
          label="New here? Create Family Account"
          variant="outline"
          testID="sign-in-create"
          onPress={() => router.push("/(auth)/create-account")}
        />
      </View>
      <View style={{ marginTop: "auto", paddingBottom: o.space.md }}>
        <LegalLinks
          prefix="By continuing you agree to the Sideline360 "
          suffix="."
          onOpen={setLegal}
        />
      </View>
      <LegalSheet doc={legal} onClose={() => setLegal(null)} />
    </OnboardingScreen>
  );
}
