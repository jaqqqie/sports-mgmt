import { usePreventRemove } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/ui";
import { clearLeavingViaTab, isLeavingViaTab } from "./leaveViaTab";

/**
 * Discard confirmation for forms (navigation contract: Add child, Edit child, Invite, Edit my profile):
 * while `dirty`, leaving asks "Discard?" (`discard-dialog`, `discard-confirm`, `discard-cancel`).
 * `ask(leave)` is for a Cancel button: it opens the same dialog and runs `leave` when the user confirms (Discard).
 * `markSaved()` before navigating away after a successful save lets that exit through (`repeat()`).
 * `copy` replaces the dialog's title and message (the new-season wizard asks "Discard this season?").
 * `intercept` runs first when leaving is attempted: return true when it handled the attempt itself (the wizard's
 * step 2 goes back to step 1), so neither the dialog nor the exit happens; it may let the exit through itself (`repeat`). `discardOnTabTap` (admin forms and the register form) makes a tab tap that pops the form leave without asking (`leaveViaTab.ts`);
 * the Kids forms (Add child, Edit child, Invite) leave it off and still ask.
 */
export type DiscardCopy = { title: string; message: string };

/** What `intercept` is told: the action that would leave, and `repeat`, which lets it through. */
export type LeaveAttempt = { action: string; repeat: () => void };

export const DISCARD = {
  title: "Discard changes?",
  message: "What you typed hasn’t been saved.",
  confirm: "Discard",
  cancel: "Keep editing",
} as const;

export type DiscardOptions = {
  copy?: DiscardCopy;
  intercept?: (attempt: LeaveAttempt) => boolean;
  discardOnTabTap?: boolean;
  /** Runs after an exit `markSaved` let through has happened, with its action (the sign-up flow returns to Home, 037). */
  onLeft?: (action: string) => void;
};

export function useDiscardGuard(
  dirty: boolean,
  { copy, intercept, discardOnTabTap = false, onLeft }: DiscardOptions = {},
): { dialog: ReactNode; markSaved: () => void; ask: (leave: () => void) => void } {
  const [open, setOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const saved = useRef(false);

  // A mark left by an earlier screen or test must not skip this guard's dialog (it is also cleared on unmount).
  useEffect(() => {
    clearLeavingViaTab();
    return clearLeavingViaTab;
  }, []);

  usePreventRemove(dirty, ({ data, repeat }) => {
    if (saved.current) {
      repeat();
      onLeft?.(data.action.type);
      return;
    }
    if (discardOnTabTap && isLeavingViaTab()) {
      clearLeavingViaTab();
      repeat();
      return;
    }
    if (intercept?.({ action: data.action.type, repeat })) return;
    pending.current = repeat;
    setOpen(true);
  });

  const markSaved = useCallback(() => {
    saved.current = true;
  }, []);

  const ask = useCallback((leave: () => void) => {
    pending.current = leave;
    setOpen(true);
  }, []);

  const dialog = (
    <ConfirmDialog
      visible={open}
      testIDPrefix="discard"
      title={copy?.title ?? DISCARD.title}
      message={copy?.message ?? DISCARD.message}
      confirmLabel={DISCARD.confirm}
      cancelLabel={DISCARD.cancel}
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
  return { dialog, markSaved, ask };
}
