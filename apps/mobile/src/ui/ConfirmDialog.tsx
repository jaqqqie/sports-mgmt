import { type ComponentRef, useRef } from "react";
import { Modal, View } from "react-native";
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
  words: { gap: t.space.sm },
  actions: { gap: t.space.sm, marginTop: t.space.sm },
}));

export type ConfirmDialogProps = {
  visible: boolean;
  title: string;
  /** Omitted: the title is the whole question. */
  message?: string;
  confirmLabel: string;
  /** Omitted: an OK-only dialog (a refusal). Android back and dismiss still call `onCancel`. */
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** The confirm button is red (removing, leaving). */
  destructive?: boolean;
  /** The confirm button ignores taps (a write is in flight). */
  confirmDisabled?: boolean;
  /** A failure line under the words (a retry's reason), announced when it appears; testID `<prefix>-error`. */
  error?: string | null;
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
  confirmDisabled = false,
  error = null,
  testIDPrefix,
}: Omit<ConfirmDialogProps, "visible"> & { testIDPrefix: string }) {
  const styles = useStyles();
  const wordsRef = useRef<ComponentRef<typeof View>>(null);
  useInitialFocus(wordsRef);
  return (
    <View style={styles.overlay} accessibilityViewIsModal testID={`${testIDPrefix}-dialog`}>
      <View style={styles.box}>
        <Card>
          {/* Title and message are read as one alert, as a system alert does (the buttons below stay separate controls).
              Focus starts on this wrapper: inside an accessible View the Texts are not accessibility elements on iOS, so the label carries both. */}
          <View
            ref={wordsRef}
            accessible
            accessibilityRole="alert"
            accessibilityLabel={
              message === undefined
                ? title
                : `${title}${/[.?!]$/.test(title) ? "" : "."} ${message}`
            }
            style={styles.words}
            testID={`${testIDPrefix}-words`}
          >
            <Heading level="heading">{title}</Heading>
            {message === undefined ? null : <Text variant="body">{message}</Text>}
          </View>
          {error ? (
            <View accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Text variant="caption" tone="danger" testID={`${testIDPrefix}-error`}>
                {error}
              </Text>
            </View>
          ) : null}
          <View style={styles.actions}>
            <Button
              label={confirmLabel}
              variant={destructive ? "danger" : "primary"}
              onPress={onConfirm}
              disabled={confirmDisabled}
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

/** A centred confirmation over a dimmed screen. Focus starts on the title-and-message alert. Android back cancels. */
export function ConfirmDialog({ visible, testIDPrefix = "confirm", ...rest }: ConfirmDialogProps) {
  if (!visible) return null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={rest.onCancel}>
      <DialogBody {...rest} testIDPrefix={testIDPrefix} />
    </Modal>
  );
}
