import { usePreventRemove } from "expo-router";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { ConfirmDialog } from "@/ui";

/**
 * Discard confirmation for forms (navigation contract: Add child, Edit child, Invite, Edit my profile):
 * while `dirty`, leaving asks "Discard?" (`discard-dialog`, `discard-confirm`, `discard-cancel`).
 * `markSaved()` before navigating away after a successful save lets that exit through (`repeat()`).
 */
export function useDiscardGuard(dirty: boolean): { dialog: ReactNode; markSaved: () => void } {
  const [open, setOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const saved = useRef(false);

  usePreventRemove(dirty, ({ repeat }) => {
    if (saved.current) {
      repeat();
      return;
    }
    pending.current = repeat;
    setOpen(true);
  });

  const markSaved = useCallback(() => {
    saved.current = true;
  }, []);

  const dialog = (
    <ConfirmDialog
      visible={open}
      testIDPrefix="discard"
      title="Discard changes?"
      message="What you typed hasn’t been saved."
      confirmLabel="Discard"
      cancelLabel="Keep editing"
      destructive
      onConfirm={() => {
        setOpen(false);
        saved.current = true;
        pending.current?.();
        pending.current = null;
      }}
      onCancel={() => {
        setOpen(false);
        pending.current = null;
      }}
    />
  );
  return { dialog, markSaved };
}
