import { possessive } from "@sm/domain";
import { ConfirmDialog } from "@/ui";

/**
 * 002's "Reset second sign-in step" confirmation, shared by the admin detail page and (007) the staff member page's role
 * cards. `first` is the person's first name; testIDs are `<testIDPrefix>-dialog`, `-confirm`, `-cancel`.
 */
export function ResetSecondStepDialog({
  visible,
  first,
  testIDPrefix,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  first: string;
  testIDPrefix: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      visible={visible}
      testIDPrefix={testIDPrefix}
      title={`Reset ${possessive(first)} second sign-in step?`}
      message={`${first}’s Face ID or authenticator is removed. They set up a new second sign-in step the next time they open Admin. You get no access to their account.`}
      confirmLabel="Reset"
      cancelLabel="Cancel"
      destructive
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
