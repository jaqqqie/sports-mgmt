import { type ReactNode, useMemo, useRef } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useReduceMotion } from "./accessibilitySettings";
import { Icon } from "./Icon";
import { shouldCloseOnRelease } from "./sheetDrag";
import { Tappable } from "./Tappable";
import { makeStyles } from "./theme";

const GRABBER = { width: 40, height: 5 } as const;
/** A drag has to move this far before it is a drag (a tap on Close stays a tap). */
const DRAG_START = 6;

const useStyles = makeStyles((t) => ({
  overlay: { flex: 1, backgroundColor: t.color.overlay, justifyContent: "flex-end" as const },
  panel: {
    maxHeight: "90%" as const,
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    alignSelf: "center" as const,
    borderTopLeftRadius: t.radius.sheet,
    borderTopRightRadius: t.radius.sheet,
    overflow: "hidden" as const,
  },
  surface: { backgroundColor: t.color.surface },
  page: { backgroundColor: t.color.background },
  header: { height: t.size.minTapTarget + t.space.sm, alignItems: "center" as const },
  grabber: {
    ...GRABBER,
    marginTop: t.space.sm,
    borderRadius: t.radius.full,
    backgroundColor: t.color.border,
  },
  close: {
    position: "absolute" as const,
    top: t.space.sm,
    right: t.space.md,
    width: t.size.minTapTarget,
    height: t.size.minTapTarget,
    borderRadius: t.radius.full,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    backgroundColor: t.color.statusNeutral,
  },
  pressed: { opacity: 0.6 },
  scroll: { flexShrink: 1 },
  content: { padding: t.space.lg, paddingTop: t.space.xs, gap: t.space.md },
}));

export type SheetProps = {
  /** On the full-screen overlay; every sheet keeps the test id its screen and phone flows already use. */
  testID: string;
  /** Close, the dimmed area, Android back, or a drag down: the caller unmounts the sheet (or sets `visible` false). */
  onClose: () => void;
  children: ReactNode;
  /** `page`: a panel in the page colour (a sheet whose content is white cards). Default `surface`. */
  tone?: "surface" | "page";
  /** False hides it while keeping its state (a confirmation asked on top of it). Default true. */
  visible?: boolean;
};

/**
 * The one bottom sheet of the app (028; HANDOFF "Sheet": grabber, round Close top right, 28 pt top corners). A transparent modal over
 * the screen, so the navigation stack never changes. It closes on the dimmed area, Close, Android back and a drag down on the
 * grabber or header (RN `PanResponder` and `Animated` only). With Reduce Motion on it fades in instead of sliding and a drag-close
 * is immediate. It lifts above the keyboard. Its content takes initial focus itself (`useInitialFocus`); a caller's own Cancel or
 * Close button stays.
 */
export function Sheet({ testID, onClose, children, tone = "surface", visible = true }: SheetProps) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const { height } = useWindowDimensions();
  const dy = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const motionRef = useRef(reduceMotion);
  motionRef.current = reduceMotion;
  const heightRef = useRef(height);
  heightRef.current = height;

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dy > DRAG_START && g.dy > Math.abs(g.dx),
        onPanResponderMove: (_e, g) => dy.setValue(Math.max(0, g.dy)),
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_e, g) => {
          if (!shouldCloseOnRelease(g.dy, g.vy)) {
            Animated.spring(dy, { toValue: 0, useNativeDriver: true }).start();
            return;
          }
          if (motionRef.current) return onCloseRef.current();
          Animated.timing(dy, {
            toValue: heightRef.current,
            duration: 150,
            useNativeDriver: true,
          }).start(() => onCloseRef.current());
        },
        onPanResponderTerminate: () => {
          Animated.spring(dy, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [dy],
  );

  return (
    <Modal
      transparent
      animationType={reduceMotion ? "fade" : "slide"}
      visible={visible}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        accessibilityViewIsModal
        testID={testID}
      >
        <Tappable
          label="Close"
          onPress={onClose}
          accessible={false}
          look="fill"
          testID={`${testID}-dim`}
        >
          {null}
        </Tappable>
        <Animated.View
          style={[
            styles.panel,
            tone === "page" ? styles.page : styles.surface,
            { transform: [{ translateY: dy }] },
          ]}
        >
          <View style={styles.header} {...pan.panHandlers}>
            <View style={styles.grabber} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              testID={`${testID}-header-close`}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Icon name="close" />
            </Pressable>
          </View>
          <ScrollView
            style={styles.scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.content}
          >
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
