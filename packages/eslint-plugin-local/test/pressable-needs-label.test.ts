import { pressableNeedsLabel } from "../src/rules/pressable-needs-label.js";
import { tester } from "./helpers.js";

tester.run("pressable-needs-label", pressableNeedsLabel, {
  valid: [
    'const a = <Pressable accessibilityRole="button" accessibilityLabel="Close" />;',
    "const a = <Pressable accessibilityRole={role} accessibilityLabel={label} onPress={f} />;",
    'const a = <Pressable role="button" aria-label="Close" />;',
    "const a = <Pressable {...props} />;",
    "const a = <View />;",
    "const a = <Text accessibilityLabel='x' />;",
  ],
  invalid: [
    { code: "const a = <Pressable />;", errors: [{ messageId: "role" }, { messageId: "label" }] },
    {
      code: 'const a = <Pressable accessibilityRole="button" />;',
      errors: [{ messageId: "label" }],
    },
    { code: 'const a = <Pressable accessibilityLabel="x" />;', errors: [{ messageId: "role" }] },
    {
      code: "const a = <TouchableOpacity onPress={f} />;",
      errors: [{ messageId: "role" }, { messageId: "label" }],
    },
  ],
});
