import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Headerless screens (sign-in, onboarding, tab roots) keep clear of the status bar. iOS scroll views
 * already inset themselves (`contentInsetAdjustmentBehavior`); Android draws edge to edge, so it needs the
 * spacer. UNVERIFIED on a device (Android edge-to-edge insets).
 */
export function StatusBarSpacer() {
  const insets = useSafeAreaInsets();
  return <View style={{ height: Platform.OS === "android" ? insets.top : 0 }} />;
}
