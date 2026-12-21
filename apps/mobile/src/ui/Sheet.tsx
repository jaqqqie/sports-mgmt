import { type ReactNode, useMemo, useRef } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  type PanResponderInstance,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useReduceMotion } from "./accessibilitySettings";
import { Icon } from "./Icon";
import { shouldCloseOnRelease, shouldTrackDrag } from "./sheetDrag";
import { Tappable } from "./Tappable";
import { makeStyles } from "./theme";

const GRABBER = { width: 40, height: 5 } as const;
/** A drag has to move this far before it is a drag (a tap on Close stays a tap). */
const DRAG_START = 6;

const useStyles = makeStyles((t) => ({
  overlay: { flex: 1, justifyContent: "flex-end" as const },
  dimmed: { backgroundColor: t.color.overlay },
  fill: { position: "absolute" as const, top: 0, right: 0, bottom: 0, left: 0 },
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

/**
 * The drag of a sheet's grabber and header (RN `PanResponder` and `Animated` only): `dy` is how far down the panel is; letting go
 * past the close rule animates it off the screen, then calls `onClose` (at once with Reduce Motion). `start: "below"` begins with
 * the panel off the screen, for a sheet that slides itself in (`RouteSheet`).
 */
export function useSheetDrag(
  onClose: () => void,
  start: "rest" | "below" = "rest",
  locked?: { current: boolean },
): { dy: Animated.Value; panHandlers: PanResponderInstance["panHandlers"] } {
  const reduceMotion = useReduceMotion();
  const { height } = useWindowDimensions();
  const dy = useRef(new Animated.Value(start === "below" ? height : 0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const motionRef = useRef(reduceMotion);
  motionRef.current = reduceMotion;
  const heightRef = useRef(height);
  heightRef.current = height;

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) =>
          shouldTrackDrag(g.dy, g.dx, locked?.current ?? false, DRAG_START),
        onPanResponderMove: (_e, g) => {
          if (!locked?.current) dy.setValue(Math.max(0, g.dy));
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_e, g) => {
          if (locked?.current) return;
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
    [dy, locked],
  );
  return { dy, panHandlers: pan.panHandlers };
}

/**
 * The look of the sheet, shared by `Sheet` (in a modal) and `RouteSheet` (a screen of its own): the full-screen overlay, the dimmed
 * area that closes it, the 28 pt panel with grabber and round Close, and the scrolling content. `backdrop` draws the dim colour
 * behind the panel; `panelOpacity` fades the panel in (Reduce Motion).
 */
export function SheetFrame({
  testID,
  onClose,
  tone = "surface",
  dy,
  panHandlers,
  backdrop,
  panelOpacity,
  children,
}: {
  testID: string;
  onClose: () => void;
  tone?: "surface" | "page";
  dy: Animated.Value;
  panHandlers: PanResponderInstance["panHandlers"];
  backdrop: ReactNode;
  panelOpacity?: Animated.Value;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <KeyboardAvoidingView
      style={styles.overlay}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      accessibilityViewIsModal
      testID={testID}
    >
      {backdrop}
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
          panelOpacity ? { opacity: panelOpacity } : null,
        ]}
      >
        <View style={styles.header} {...panHandlers}>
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
  );
}

/** A solid dim colour over the whole overlay. */
export function Dim({ opacity }: { opacity?: Animated.Value }) {
  const styles = useStyles();
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.fill, styles.dimmed, opacity ? { opacity } : null]}
    />
  );
}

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
 * grabber or header. With Reduce Motion on it fades in instead of sliding and a drag-close is immediate. It lifts above the keyboard.
 * Its content takes initial focus itself (`useInitialFocus`); a caller's own Cancel or Close button stays. A sheet that is a route
 * of its own (an event, 030) is `RouteSheet`.
 */
export function Sheet({ testID, onClose, children, tone = "surface", visible = true }: SheetProps) {
  const reduceMotion = useReduceMotion();
  const { dy, panHandlers } = useSheetDrag(onClose);
  return (
    <Modal
      transparent
      animationType={reduceMotion ? "fade" : "slide"}
      visible={visible}
      onRequestClose={onClose}
    >
      <SheetFrame
        testID={testID}
        onClose={onClose}
        tone={tone}
        dy={dy}
        panHandlers={panHandlers}
        backdrop={<Dim />}
      >
        {children}
      </SheetFrame>
    </Modal>
  );
}
