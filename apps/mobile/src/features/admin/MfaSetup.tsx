import { useEffect, useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { ActionError, AlertText } from "@/features/common/errors";
import { enrolPasskey } from "@/mfa/client";
import { passkeyClient } from "@/mfa/passkey/impl";
import { isPasskeyError } from "@/mfa/passkey/types";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Button, ConfirmDialog, Heading, Screen, Text } from "@/ui";
import { biometricName, LOCKED_MESSAGE } from "./wording";

export type MfaSetupProps = {
  /** The passkey is saved and verified. */
  onEnrolled: () => void;
  onUseAuthenticator: () => void;
  /** After "Stop setting up?" is confirmed. Nothing was saved. */
  onCancel: () => void;
  /** False on a pushed page, whose native header already clears the status bar. */
  root?: boolean;
};

/**
 * MFA setup (US1-4, FR-009; mockup 2): turn on Face ID / fingerprint for Admin. The default factor is a passkey saved
 * to the phone's password manager. The authenticator app is offered only when the phone can't save a passkey (unsupported,
 * or a save that failed, not one the user cancelled; FR-009). Focus: the heading. Cancel asks "Stop setting up?".
 */
export function MfaSetup({ onEnrolled, onUseAuthenticator, onCancel, root = true }: MfaSetupProps) {
  const headingRef = useRef(null);
  useInitialFocus(headingRef);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [stopOpen, setStopOpen] = useState(false);
  const name = biometricName();

  useEffect(() => {
    let alive = true;
    void passkeyClient.isSupported().then((ok) => {
      if (alive) setSupported(ok);
    });
    return () => {
      alive = false;
    };
  }, []);

  const start = async () => {
    setError(null);
    setBusy(true);
    try {
      await enrolPasskey();
      onEnrolled();
    } catch (e) {
      if (!isPasskeyError(e, "cancelled")) setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll testID="mfa-setup">
      {root ? <StatusBarSpacer /> : null}
      <Heading ref={headingRef} testID="mfa-setup-heading" level="display">
        Turn on {name} for Admin
      </Heading>
      <Text variant="body">
        Admin screens need a second sign-in step, on top of your email. With {name} your phone saves
        a passkey in its password manager, so you don't need another app.
      </Text>
      {error && isPasskeyError(error) ? (
        <AlertText
          testID="mfa-setup-error"
          message={`We couldn't save a passkey on this phone. You can use an authenticator app instead.`}
        />
      ) : error ? (
        <ActionError
          error={error}
          testID="mfa-setup-error"
          byCode={
            isApiError(error, "mfa_already_enrolled")
              ? { mfa_already_enrolled: "A second sign-in step is already set up." }
              : { mfa_locked: LOCKED_MESSAGE }
          }
          onRetry={() => void start()}
        />
      ) : null}
      {supported === false ? (
        <Text variant="body" tone="muted" testID="mfa-setup-unsupported">
          This phone can't save a passkey, so use an authenticator app instead.
        </Text>
      ) : (
        <Button
          label={`Use ${name}`}
          onPress={() => void start()}
          loading={busy}
          testID="mfa-setup-passkey"
        />
      )}
      {supported === false || (error && isPasskeyError(error)) ? (
        <Button
          label="Use an authenticator app"
          variant="secondary"
          onPress={onUseAuthenticator}
          testID="mfa-setup-totp-link"
        />
      ) : null}
      <Button
        label="Cancel"
        variant="secondary"
        onPress={() => setStopOpen(true)}
        testID="mfa-setup-cancel"
      />
      <ConfirmDialog
        visible={stopOpen}
        testIDPrefix="mfa-setup-stop"
        title="Stop setting up?"
        message="Nothing is saved. You can set up the second sign-in step the next time you open Admin."
        confirmLabel="Stop setting up"
        cancelLabel="Keep going"
        onConfirm={() => {
          setStopOpen(false);
          onCancel();
        }}
        onCancel={() => setStopOpen(false)}
      />
    </Screen>
  );
}
