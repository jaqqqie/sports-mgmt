import { View } from "react-native";
import { makeStyles } from "@/ui";

const useStyles = makeStyles((t) => ({
  cover: {
    position: "absolute" as const,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: t.color.background,
  },
}));

/**
 * An opaque cover over the whole app while it is not `active` and unlock is on, so the app-switcher
 * snapshot shows no personal data (plan "Biometric lock"; spike S3: shown on `inactive`).
 */
export function PrivacyCover() {
  const styles = useStyles();
  return <View testID="privacy-cover" style={styles.cover} />;
}
