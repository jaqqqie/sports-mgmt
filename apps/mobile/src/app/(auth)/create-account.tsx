import { onboardingTheme } from "@sm/theme";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { requestCode } from "@/auth/sign-in";
import { setAccountDraft } from "@/onboarding/accountDraft";
import { setAlertsChoice } from "@/onboarding/alertsChoice";
import { clearTermsAccepted, setTermsAccepted } from "@/onboarding/termsAccepted";
import {
  Banner,
  Button,
  Card,
  CheckboxRow,
  Heading,
  Icon,
  OnboardingThemeProvider,
  Screen,
  SwitchRow,
  Text,
  TextField,
} from "@/ui";
import { LEGAL_VERSION } from "@/ui/legalContent";
import {
  AccountStepper,
  CreateAccountHeader,
  LegalLinks,
  LegalSheet,
  OnboardingFonts,
} from "@/ui/Onboarding";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Create account, step 1 of 3. The look matches the approved mockup. Submitting still uses the
 * existing email-code sign-in (no password, ADR 0004): the names are not sent to the backend.
 * 057: the alerts switch (push only, starts off) is kept in memory and decides whether first sign-in asks the notifications
 * question; it records nothing itself.
 * 055: the names and phone are kept in memory for profile setup, which is where they are saved.
 * 058: so is the tick on the terms, which profile setup records.
 */
export default function CreateAccount() {
  const router = useRouter();
  const firstRef = useRef(null);
  useInitialFocus(firstRef, { keyboard: true });
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [alerts, setAlerts] = useState(false);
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
    if (!agreed) {
      setError("Agree to the Terms of Service and Privacy Policy to continue.");
      return;
    }
    setError(null);
    setBusy(true);
    const failure = await requestCode(address);
    setBusy(false);
    if (failure === null) {
      setAccountDraft(address, { firstName, lastName, phone });
      setAlertsChoice(address, alerts);
      // Only reached with the box ticked.
      setTermsAccepted(address, LEGAL_VERSION);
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
    <OnboardingThemeProvider>
      <OnboardingFonts>
        <Screen
          scroll
          keyboardPersistTaps
          headerless
          header={<CreateAccountHeader onBack={() => router.back()} />}
          footer={
            <Button
              label="Create Account"
              onPress={() => void submit()}
              loading={busy}
              testID="create-account-submit"
              trailing={<Icon name="forward" color="onAccent" />}
            />
          }
          footerFloats={false}
        >
          <AccountStepper />
          <Heading level="title">CREATE YOUR ACCOUNT</Heading>
          <Text variant="body" tone="muted">
            Step 1 of 3 · Set up the primary parent login for your family.
          </Text>
          <View style={{ flexDirection: "row", gap: onboardingTheme.space.sm }}>
            <View style={{ flex: 1 }}>
              <TextField
                ref={firstRef}
                testID="create-account-first-name"
                label="First Name"
                value={firstName}
                onChangeText={setFirstName}
                autoComplete="given-name"
                textContentType="givenName"
                autoCapitalize="words"
              />
            </View>
            <View style={{ flex: 1 }}>
              <TextField
                testID="create-account-last-name"
                label="Last Name"
                value={lastName}
                onChangeText={setLastName}
                autoComplete="family-name"
                textContentType="familyName"
                autoCapitalize="words"
              />
            </View>
          </View>
          <TextField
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
          <TextField
            testID="create-account-phone"
            label="Mobile Phone"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
          />
          <Card>
            <SwitchRow
              testID="create-account-alerts"
              label="Receive team & registration alerts by push notification"
              description="Game-day changes, registration reminders, and club updates."
              value={alerts}
              onValueChange={setAlerts}
            />
          </Card>
          <CheckboxRow
            testID="create-account-terms"
            label="I agree to the Terms of Service and Privacy Policy, and confirm I am a parent or legal guardian"
            checked={agreed}
            onChange={(next) => {
              setAgreed(next);
              // 058: unticking after a code was sent takes the tick back.
              if (!next) clearTermsAccepted();
            }}
            labelContent={
              <LegalLinks
                prefix="I agree to the "
                suffix=", and confirm I am a parent or legal guardian."
                align="left"
                onOpen={setLegal}
              />
            }
          />
          <LegalSheet doc={legal} onClose={() => setLegal(null)} />
          {error ? (
            <Text
              testID="create-account-error"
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
        </Screen>
      </OnboardingFonts>
    </OnboardingThemeProvider>
  );
}
