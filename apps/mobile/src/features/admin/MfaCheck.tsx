import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, AlertText } from "@/features/common/errors";
import { checkWithCode, checkWithPasskey } from "@/mfa/client";
import { passkeyAutoStart } from "@/mfa/passkey/impl";
import { isPasskeyError } from "@/mfa/passkey/types";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Button, Heading, Screen, Text, TextField } from "@/ui";
import { biometricName, LOCKED_MESSAGE, retryAfter, WRONG_CODE } from "./wording";

export type MfaCheckProps = {
  kind: "passkey" | "totp";
  /** The service says tries are refused until then (FR-008). */
  lockedUntil: string | null;
  onPassed: () => void;
  onCantUse: () => void;
  /** Back to the tab the user came from. */
  onCancel: () => void;
  /** False on a pushed page, whose native header already clears the status bar. */
  root?: boolean;
};

/**
 * MFA check (US1-6, FR-007; mockup 4): "Confirm it's you for Admin" with the passkey (the prompt starts at once on
 * a real phone) or a 6-digit code. Wrong tries say only that it didn't work; five wrong ones lock it for a while
 * (FR-008). Focus: the code field for an authenticator, the heading otherwise.
 */
export function MfaCheck({
  kind,
  lockedUntil,
  onPassed,
  onCantUse,
  onCancel,
  root = true,
}: MfaCheckProps) {
  const queryClient = useQueryClient();
  const headingRef = useRef(null);
  const codeRef = useRef(null);
  useFocusWhenReady(kind === "totp" ? codeRef : headingRef, true, { keyboard: kind === "totp" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [lockedNow, setLockedNow] = useState(false);
  const locked = lockedNow || lockedUntil !== null;
  const name = biometricName();

  const attempt = async (run: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await run();
      onPassed();
    } catch (e) {
      if (isPasskeyError(e, "cancelled")) return;
      setCode("");
      if (isApiError(e, "mfa_locked")) {
        setLockedNow(true);
        void queryClient.invalidateQueries({ queryKey: queryKeys.mfa });
      } else {
        setError(e);
      }
    } finally {
      setBusy(false);
    }
  };

  const confirmWithPasskey = () => attempt(checkWithPasskey);
  const submitCode = () => attempt(() => checkWithCode(code));

  const started = useRef(false);
  const autoStart = useEffectEvent(() => {
    if (started.current || kind !== "passkey" || !passkeyAutoStart || lockedUntil) return;
    started.current = true;
    void confirmWithPasskey();
  });
  useEffect(() => autoStart(), []);

  const wrong =
    error && (isApiError(error, "mfa_invalid") || isPasskeyError(error)) ? (
      <AlertText message={WRONG_CODE} testID="mfa-check-error" />
    ) : error ? (
      <ActionError error={error} testID="mfa-check-error" />
    ) : null;

  return (
    <Screen scroll testID="mfa-check" keyboardPersistTaps>
      {root ? <StatusBarSpacer /> : null}
      <Heading ref={headingRef} testID="mfa-check-heading" level="display">
        Confirm it's you for Admin
      </Heading>
      <Text variant="body">
        {kind === "passkey"
          ? `Use ${name} to open Admin. This is your second sign-in step.`
          : "Type the 6-digit code from your authenticator app. This is your second sign-in step."}
      </Text>
      {locked ? (
        <AlertText
          testID="mfa-check-locked"
          message={`${LOCKED_MESSAGE} ${retryAfter(lockedUntil)}`.trim()}
        />
      ) : (
        wrong
      )}
      {kind === "passkey" ? (
        <Button
          label={`Use ${name}`}
          onPress={() => void confirmWithPasskey()}
          loading={busy}
          testID="mfa-check-passkey"
        />
      ) : (
        <>
          <TextField
            ref={codeRef}
            label="6-digit code"
            testID="mfa-check-code"
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={6}
          />
          <Button
            label="Confirm"
            onPress={() => void submitCode()}
            disabled={code.length !== 6}
            loading={busy}
            testID="mfa-check-submit"
          />
        </>
      )}
      <Button
        label={`Can't use ${name} here`}
        variant="secondary"
        onPress={onCantUse}
        testID="mfa-check-cant-use"
      />
      <Button label="Cancel" variant="secondary" onPress={onCancel} testID="mfa-check-cancel" />
    </Screen>
  );
}
