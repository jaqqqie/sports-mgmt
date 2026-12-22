import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { DISCARD } from "@/features/common/useDiscardGuard";
import { consumeOrigin } from "@/features/notices/origin";
import { ConfirmDialog } from "@/ui";
import { SignUpFlow } from "./SignUpFlow";

/**
 * One season's sign-up at a time. Another season's link opened over this page reuses the route with a new code (Expo Router), with no
 * Back for the discard guard to hold: with a grade picked it asks first, and Keep editing stays on the season being filled in.
 */
export function SignUpPage({ code }: { code: string }) {
  const router = useRouter();
  const [shown, setShown] = useState(code);
  const [dirty, setDirty] = useState(false);
  const onDirty = useCallback((d: boolean) => setDirty(d), []);
  const asked = code !== shown;
  if (asked && !dirty) setShown(code);
  return (
    <>
      <SignUpFlow key={shown} code={shown} onDirty={onDirty} />
      <ConfirmDialog
        visible={asked && dirty}
        testIDPrefix="signup-switch"
        title={DISCARD.title}
        message={DISCARD.message}
        confirmLabel={DISCARD.confirm}
        cancelLabel={DISCARD.cancel}
        destructive
        onConfirm={() => {
          setDirty(false);
          setShown(code);
        }}
        onCancel={() => {
          // The other link may have come from Needs you: its mark must not wait for a later visit.
          consumeOrigin(code);
          router.setParams({ c: shown });
        }}
      />
    </>
  );
}
