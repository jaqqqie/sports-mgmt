/**
 * local/no-style-literal (FR-032, theme-tokens contract)
 *
 * Inside StyleSheet.create(...) arguments, makeStyles(...) callbacks and style-like JSX props
 * (`style`, `contentContainerStyle`, any `*Style`), a property whose key is one of:
 *   colour:     color, *Color (backgroundColor, borderColor, borderTopColor, tintColor, ...)
 *   type:       fontSize, lineHeight, fontFamily, fontWeight, letterSpacing
 *   spacing:    padding*, margin*, gap, rowGap, columnGap, top, right, bottom, left, inset*
 *   shape:      borderRadius, border*Radius, border*Width
 *   layout:     width, minWidth, maxWidth, height, minHeight, maxHeight
 * must not have a numeric or string literal value (a leading unary minus counts as a literal).
 *
 * Allow-list (the only literals accepted for those keys):
 *   - 0
 *   - 'auto'
 *   - percentage strings ('100%', '50%')
 * Always allowed: any non-literal expression (theme reads such as `t.space.md`, `t.type.body.fontSize`,
 * `StyleSheet.hairlineWidth`, computed values), and any key outside the list above (flex, flexGrow,
 * flexDirection, alignItems, opacity, zIndex, aspectRatio, ...). Branches of ?: and &&/|| are inspected.
 * Not detected: style objects built outside the contexts above (e.g. a bare `const s: ViewStyle = {...}`).
 */
import { propKeyName, stringValue, valueLeaves } from "../colors.js";

const STYLE_KEY =
  /^(?:.*Color|color|fontSize|lineHeight|fontFamily|fontWeight|letterSpacing|padding.*|margin.*|gap|rowGap|columnGap|top|right|bottom|left|inset.*|borderRadius|border.*Radius|border.*Width|width|minWidth|maxWidth|height|minHeight|maxHeight)$/;
const STYLE_PROP = /^style$|Style$/;
const PERCENT = /^-?\d+(?:\.\d+)?%$/;

function isStyleContext(ancestor) {
  if (ancestor.type === "CallExpression") {
    const c = ancestor.callee;
    if (c.type === "Identifier" && c.name === "makeStyles") return true;
    if (
      c.type === "MemberExpression" &&
      !c.computed &&
      c.object.type === "Identifier" &&
      c.object.name === "StyleSheet" &&
      c.property.type === "Identifier" &&
      c.property.name === "create"
    ) {
      return true;
    }
  }
  if (ancestor.type === "JSXAttribute" && ancestor.name.type === "JSXIdentifier") {
    return STYLE_PROP.test(ancestor.name.name);
  }
  return false;
}

/** @type {import('eslint').Rule.RuleModule} */
export const noStyleLiteral = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow literal style values for colour, type, spacing, radius and size (FR-032).",
    },
    schema: [],
    messages: {
      literal:
        "Literal {{value}} for style key '{{key}}': use a theme token (colour role, type role, space or radius step, size). Allowed literals: 0, 'auto', percentages.",
    },
  },
  create(context) {
    return {
      Property(node) {
        if (node.parent.type !== "ObjectExpression") return;
        const key = propKeyName(node);
        if (key === null || !STYLE_KEY.test(key)) return;
        if (!context.sourceCode.getAncestors(node).some(isStyleContext)) return;
        for (const leaf of valueLeaves(node.value)) {
          let text = null;
          const s = stringValue(leaf);
          if (s !== null) {
            const v = s.trim();
            if (v !== "auto" && !PERCENT.test(v)) text = JSON.stringify(s);
          } else if (leaf.type === "Literal" && typeof leaf.value === "number") {
            if (leaf.value !== 0) text = String(leaf.raw ?? leaf.value);
          } else if (
            leaf.type === "UnaryExpression" &&
            (leaf.operator === "-" || leaf.operator === "+") &&
            leaf.argument.type === "Literal" &&
            typeof leaf.argument.value === "number"
          ) {
            if (leaf.argument.value !== 0) text = `${leaf.operator}${leaf.argument.raw}`;
          }
          if (text !== null)
            context.report({ node: leaf, messageId: "literal", data: { value: text, key } });
        }
      },
    };
  },
};
