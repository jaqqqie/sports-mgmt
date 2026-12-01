/**
 * local/no-color-literal (FR-032)
 *
 * Colours live only in packages/theme. Reports colour literals in apps/mobile/src:
 *  - hex (#rgb, #rgba, #rrggbb, #rrggbbaa) and rgb()/rgba()/hsl()/hsla() strings, in ANY JSX attribute
 *    value or object property value;
 *  - CSS named colours ('red', 'white', ...) only where the JSX attribute or property key looks like a
 *    colour (name contains "color"/"colour", or is tint, fill, stroke), so words like `label="orange"`
 *    are not false positives.
 * Branches of ?: and &&/|| are inspected. Values read from the theme (`t.color.text`) are never literals.
 * Allow-list: none. The ThemeProvider bridge needs no literal, so there is no ui/theme exemption.
 */
import { FUNC, HEX, NAMED_COLORS, propKeyName, stringValue, valueLeaves } from "../colors.js";

const COLOR_KEY = /colou?r|^(?:tint|fill|stroke)$/i;

/** @type {import('eslint').Rule.RuleModule} */
export const noColorLiteral = {
  meta: {
    type: "problem",
    docs: { description: "Disallow colour literals; take colours from the theme tokens (FR-032)." },
    schema: [],
    messages: {
      literal: "Colour literal {{value}}: use a theme colour role (useTheme().color.*) instead.",
    },
  },
  create(context) {
    /** @param {any} valueNode @param {string|null} key */
    function check(valueNode, key) {
      for (const leaf of valueLeaves(valueNode)) {
        const s = stringValue(leaf);
        if (s === null) continue;
        const v = s.trim();
        const colourKey = key !== null && COLOR_KEY.test(key);
        if (HEX.test(v) || FUNC.test(v) || (colourKey && NAMED_COLORS.has(v.toLowerCase()))) {
          context.report({ node: leaf, messageId: "literal", data: { value: JSON.stringify(s) } });
        }
      }
    }
    return {
      JSXAttribute(node) {
        if (node.value)
          check(node.value, node.name.type === "JSXIdentifier" ? node.name.name : null);
      },
      Property(node) {
        if (node.parent.type !== "ObjectExpression") return;
        check(node.value, propKeyName(node));
      },
    };
  },
};
