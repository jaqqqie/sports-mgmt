import { onboarding } from "@sm/theme";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { requestCode } from "@/auth/sign-in";
import { Banner } from "@/ui";
import {
  AccountStepper,
  AlertsToggle,
  CreateAccountHeader,
  ForwardMark,
  LegalSheet,
  OnboardingButton,
  OnboardingField,
  OnboardingScreen,
  OnboardingText,
  PasswordField,
  StrengthMeter,
  TermsCheck,
} from "@/ui/Onboarding";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const o = onboarding;

/**
 * Create account, step 1 of 3. The look matches the approved mockup. Submitting still uses the
 * existing email-code sign-in: the password, SMS toggle, and names are not sent to the backend.
 */
export default function CreateAccount() {
  const router = useRouter();
  const firstRef = useRef(null);
  useInitialFocus(firstRef, { keyboard: true });
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [alerts, setAlerts] = useState(true);
  const [agreed, setAgreed] = useState(false);
  const [legal, setLegal] = useState<"terms" | "privacy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const address = email.trim();
    setOffline(false);
    if (!firstName.trim() || !lastName.trim()) {
      setError("Enter your first and last name.");
      return;
    }
    if (!EMAIL.test(address)) {
      setError("Enter your email address, like name@example.com.");
      return;
    }
    if (!phone.trim()) {
      setError("Enter your mobile phone.");
      return;
    }
    if (!password) {
      setError("Enter a password.");
      return;
    }
    if (!agreed) {
      setError("Agree to the Terms of Service and Privacy Policy to continue.");
      return;
    }
    setError(null);
    setBusy(true);
    const failure = await requestCode(address);
    setBusy(false);
    if (failure === null) {
      router.push({ pathname: "/(auth)/code", params: { email: address, from: "create" } });
    } else if (failure === "network") {
      setOffline(true);
    } else if (failure === "rate_limited") {
      setError("Too many codes requested. Wait a few minutes, then try again.");
    } else {
      setError("We couldn't send a code. Check the address and try again.");
    }
  };

  return (
    <OnboardingScreen
      header={<CreateAccountHeader onBack={() => router.back()} />}
      footer={
        <OnboardingButton
          label="Create Account"
          onPress={() => void submit()}
          loading={busy}
          testID="create-account-submit"
          trailing={<ForwardMark />}
        />
      }
    >
      <AccountStepper />
      <View style={{ gap: o.space.xs }}>
        <OnboardingText look="heading" color={o.color.heading} header>
          Create your account
        </OnboardingText>
        <OnboardingText look="subtitle" color={o.color.subtle}>
          Step 1 of 3 · Set up the primary parent login for your family.
        </OnboardingText>
      </View>
      <View style={{ flexDirection: "row", gap: o.space.sm }}>
        <OnboardingField
          ref={firstRef}
          testID="create-account-first-name"
          label="First Name"
          value={firstName}
          onChangeText={setFirstName}
          autoComplete="given-name"
          textContentType="givenName"
          autoCapitalize="words"
        />
        <OnboardingField
          testID="create-account-last-name"
          label="Last Name"
          value={lastName}
          onChangeText={setLastName}
          autoComplete="family-name"
          textContentType="familyName"
          autoCapitalize="words"
        />
      </View>
      <OnboardingField
        testID="create-account-email"
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        textContentType="emailAddress"
      />
      <OnboardingField
        testID="create-account-phone"
        label="Mobile Phone"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
      />
      <View>
        <PasswordField
          testID="create-account-password"
          label="Password"
          value={password}
          onChangeText={setPassword}
          autoComplete="new-password"
        />
        <StrengthMeter password={password} />
      </View>
      <AlertsToggle value={alerts} onValueChange={setAlerts} />
      <TermsCheck checked={agreed} onChange={setAgreed} onOpenLegal={setLegal} />
      <LegalSheet doc={legal} onClose={() => setLegal(null)} />
      {error ? (
        <OnboardingText testID="create-account-error" look="legal" color={o.color.danger} alert>
          {error}
        </OnboardingText>
      ) : null}
      {offline ? (
        <Banner
          kind="offline"
          message="You're offline. Check your connection."
          onRetry={() => void submit()}
        />
      ) : null}
    </OnboardingScreen>
  );
}
