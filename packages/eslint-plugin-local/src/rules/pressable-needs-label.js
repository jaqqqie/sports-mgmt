/**
 * local/pressable-needs-label (FR-030) - for src/ui/** only.
 *
 * Reports a JSX `Pressable` (or TouchableOpacity/TouchableHighlight/TouchableWithoutFeedback) that lacks
 * `accessibilityRole` (or `role`) or `accessibilityLabel` (or `aria-label`). A spread attribute is trusted
 * to carry them (the primitive's own props type requires the label).
 */
const NAMES = new Set([
  "Pressable",
  "TouchableOpacity",
  "TouchableHighlight",
  "TouchableWithoutFeedback",
]);

/** @type {import('eslint').Rule.RuleModule} */
export const pressableNeedsLabel = {
  meta: {
    type: "problem",
    docs: {
      description: "Require accessibilityRole and accessibilityLabel on every Pressable in src/ui.",
    },
    schema: [],
    messages: {
      role: "Pressable needs an accessibilityRole.",
      label: "Pressable needs an accessibilityLabel.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || !NAMES.has(node.name.name)) return;
        if (node.attributes.some((a) => a.type === "JSXSpreadAttribute")) return;
        const names = new Set(
          node.attributes.filter((a) => a.type === "JSXAttribute").map((a) => a.name.name),
        );
        if (!names.has("accessibilityRole") && !names.has("role")) {
          context.report({ node, messageId: "role" });
        }
        if (!names.has("accessibilityLabel") && !names.has("aria-label")) {
          context.report({ node, messageId: "label" });
        }
      },
    };
  },
};
