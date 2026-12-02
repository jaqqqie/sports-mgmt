import { type ComponentRef, useRef } from "react";
import { Modal, type Text as RNText, View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { Button } from "./Button";
import { Card } from "./Card";
import { Heading, Text } from "./Text";
import { makeStyles } from "./theme";

const useStyles = makeStyles((t) => ({
  overlay: {
    flex: 1,
    backgroundColor: t.color.overlay,
    justifyContent: "center" as const,
    alignItems: "center" as const,
    padding: t.space.lg,
  },
  box: { width: "100%" as const, maxWidth: t.layout.maxContentWidth },
  actions: { gap: t.space.sm, marginTop: t.space.sm },
}));

export type ConfirmDialogProps = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  /** Omitted: an OK-only dialog (a refusal). Android back and dismiss still call `onCancel`. */
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** The confirm button is red (removing, leaving). */
  destructive?: boolean;
  /** testIDs become `<prefix>-dialog`, `<prefix>-confirm`, `<prefix>-cancel`. Default "confirm". */
  testIDPrefix?: string;
};

function DialogBody({
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  destructive,
  testIDPrefix,
}: Omit<ConfirmDialogProps, "visible"> & { testIDPrefix: string }) {
  const styles = useStyles();
  const messageRef = useRef<ComponentRef<typeof RNText>>(null);
  useInitialFocus(messageRef);
  return (
    <View style={styles.overlay} accessibilityViewIsModal testID={`${testIDPrefix}-dialog`}>
      <View style={styles.box}>
        <Card>
          <Heading level="heading">{title}</Heading>
          <Text ref={messageRef} variant="body">
            {message}
          </Text>
          <View style={styles.actions}>
            <Button
              label={confirmLabel}
              variant={destructive ? "danger" : "primary"}
              onPress={onConfirm}
              testID={`${testIDPrefix}-confirm`}
            />
            {cancelLabel === undefined ? null : (
              <Button
                label={cancelLabel}
                variant="secondary"
                onPress={onCancel}
                testID={`${testIDPrefix}-cancel`}
              />
            )}
          </View>
        </Card>
      </View>
    </View>
  );
}

/** A centred confirmation over a dimmed screen. Focus starts on the message. Android back cancels. */
export function ConfirmDialog({ visible, testIDPrefix = "confirm", ...rest }: ConfirmDialogProps) {
  if (!visible) return null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={rest.onCancel}>
      <DialogBody {...rest} testIDPrefix={testIDPrefix} />
    </Modal>
  );
}
