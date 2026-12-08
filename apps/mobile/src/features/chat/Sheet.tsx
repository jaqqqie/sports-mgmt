import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, View } from "react-native";
import { makeStyles, Tappable } from "@/ui";

const useStyles = makeStyles((t) => ({
  overlay: { flex: 1, backgroundColor: t.color.overlay, justifyContent: "flex-end" as const },
  panel: {
    maxHeight: "85%" as const,
    backgroundColor: t.color.surface,
    borderTopLeftRadius: t.radius.lg,
    borderTopRightRadius: t.radius.lg,
    borderTopWidth: t.size.hairline,
    borderColor: t.color.border,
  },
  content: {
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    alignSelf: "center" as const,
    padding: t.space.lg,
    gap: t.space.md,
  },
}));

/**
 * An in-screen bottom sheet (the long-press menu, who reacted, the report sheet, room info): a transparent modal over the room, so the
 * stack never changes (plan "Navigation-stack tests" 10). Tapping the dimmed area or Android back calls `onClose`; every sheet also
 * has its own Close or Cancel button, which is what a screen reader uses. It lifts above the keyboard, so a sheet with a field (the report note) keeps its buttons in reach. The sheet's first element takes focus (its content does that).
 */
export function Sheet({
  testID,
  onClose,
  children,
}: {
  testID: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        accessibilityViewIsModal
        testID={testID}
      >
        <Tappable label="Close" onPress={onClose} accessible={false} look="fill">
          {null}
        </Tappable>
        <View style={styles.panel}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <View style={styles.content}>{children}</View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
