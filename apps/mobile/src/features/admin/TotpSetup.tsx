import * as Clipboard from "expo-clipboard";
import { useEffect, useRef, useState } from "react";
import { Linking, Platform } from "react-native";
import { announce } from "@/a11y/announce";
import { useInitialFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { ActionError, AlertText, LoadError } from "@/features/common/errors";
import { beginTotp, confirmTotp, type TotpEnrolment } from "@/mfa/client";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Button, Card, Heading, Screen, Text, TextField } from "@/ui";
import { LOCKED_MESSAGE, WRONG_CODE } from "./wording";

export type TotpSetupProps = {
  onEnrolled: () => void;
  /** Back to the Face ID screen. */
  onBack: () => void;
  /** False on a pushed page, whose native header already clears the status bar. */
  root?: boolean;
};

/**
 * Authenticator-app setup (US1-4b, FR-009; mockup 2b): on this phone only, by one-tap link or the copied setup
 * key, confirmed with a current 6-digit code. The key exists only in this response and is never logged (FR-025).
 */
export function TotpSetup({ onEnrolled, onBack, root = true }: TotpSetupProps) {
  const headingRef = useRef(null);
  useInitialFocus(headingRef);
  const [enrolment, setEnrolment] = useState<TotpEnrolment | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the load after a failure
  useEffect(() => {
    let alive = true;
    setLoadError(null);
    beginTotp().then(
      (e) => {
        if (alive) setEnrolment(e);
      },
      (e: unknown) => {
        if (alive) setLoadError(e);
      },
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const open = async () => {
    if (!enrolment) return;
    try {
      await Linking.openURL(enrolment.uri);
    } catch {
      setNote("No authenticator app opened. Copy the setup key and add it in your authenticator.");
    }
  };

  const copy = async () => {
    if (!enrolment) return;
    await Clipboard.setStringAsync(enrolment.secret);
    setNote("Setup key copied.");
    announce("Setup key copied.");
  };

  const confirm = async () => {
    if (!enrolment) return;
    setError(null);
    setBusy(true);
    try {
      await confirmTotp(enrolment, code);
      onEnrolled();
    } catch (e) {
      setCode("");
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll testID="mfa-totp" keyboardPersistTaps>
      {root ? <StatusBarSpacer /> : null}
      <Heading ref={headingRef} testID="mfa-totp-heading" level="display">
        Add an authenticator app
      </Heading>
      <Text variant="body">
        {Platform.OS === "ios"
          ? "Add Sports Mgmt to an authenticator on this phone, such as your phone's password manager or an authenticator app."
          : "Add Sports Mgmt to an authenticator app on this phone. If you don't have one, install one first."}{" "}
        You don't need a second device. Then type the 6-digit code it shows.
      </Text>
      {loadError ? <LoadError error={loadError} onRetry={() => setAttempt((n) => n + 1)} /> : null}
      {enrolment ? (
        <>
          <Card>
            <Text variant="label">Setup key</Text>
            <Text variant="body" selectable testID="mfa-totp-key">
              {enrolment.secret}
            </Text>
          </Card>
          <Button
            label="Open authenticator app"
            onPress={() => void open()}
            testID="mfa-totp-open-app"
          />
          <Button
            label="Copy setup key"
            variant="secondary"
            onPress={() => void copy()}
            testID="mfa-totp-copy-key"
          />
          {note ? (
            <Text variant="caption" tone="muted">
              {note}
            </Text>
          ) : null}
          <TextField
            label="6-digit code"
            testID="mfa-totp-code"
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={6}
          />
          {error && isApiError(error, "mfa_invalid") ? (
            <AlertText message={WRONG_CODE} testID="mfa-totp-error" />
          ) : error ? (
            <ActionError
              error={error}
              testID="mfa-totp-error"
              byCode={{ mfa_locked: LOCKED_MESSAGE }}
            />
          ) : null}
          <Button
            label="Confirm"
            onPress={() => void confirm()}
            disabled={code.length !== 6}
            loading={busy}
            testID="mfa-totp-confirm"
          />
        </>
      ) : null}
      <Button label="Back" variant="secondary" onPress={onBack} testID="mfa-totp-back" />
    </Screen>
  );
}
