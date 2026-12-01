/**
 * local/no-disable-font-scaling (FR-030, Dynamic Type)
 *
 * Reports, on JSX attributes and object properties (e.g. Text.defaultProps, props objects):
 *   - allowFontScaling={false}
 *   - maxFontSizeMultiplier with a numeric literal below 2 (negative included).
 * Allowed: allowFontScaling true or any non-literal; maxFontSizeMultiplier >= 2; maxFontSizeMultiplier 0
 * (React Native treats 0 as "no limit"); non-literal values.
 */
import { propKeyName, valueLeaves } from "../colors.js";

/** @type {import('eslint').Rule.RuleModule} */
export const noDisableFontScaling = {
  meta: {
    type: "problem",
    docs: { description: "Disallow turning off or capping Dynamic Type scaling below 2x." },
    schema: [],
    messages: {
      off: "allowFontScaling={false} breaks Dynamic Type; remove it.",
      low: "maxFontSizeMultiplier below 2 breaks Dynamic Type; use 2 or more (or omit).",
    },
  },
  create(context) {
    function numeric(leaf) {
      if (leaf.type === "Literal" && typeof leaf.value === "number") return leaf.value;
      if (
        leaf.type === "UnaryExpression" &&
        leaf.operator === "-" &&
        leaf.argument.type === "Literal" &&
        typeof leaf.argument.value === "number"
      ) {
        return -leaf.argument.value;
      }
      return null;
    }
    function check(name, valueNode) {
      for (const leaf of valueLeaves(valueNode)) {
        if (name === "allowFontScaling" && leaf.type === "Literal" && leaf.value === false) {
          context.report({ node: leaf, messageId: "off" });
        } else if (name === "maxFontSizeMultiplier") {
          const n = numeric(leaf);
          if (n !== null && n !== 0 && n < 2) context.report({ node: leaf, messageId: "low" });
        }
      }
    }
    return {
      JSXAttribute(node) {
        if (node.name.type === "JSXIdentifier" && node.value) check(node.name.name, node.value);
      },
      Property(node) {
        if (node.parent.type !== "ObjectExpression") return;
        const key = propKeyName(node);
        if (key !== null) check(key, node.value);
      },
    };
  },
};
