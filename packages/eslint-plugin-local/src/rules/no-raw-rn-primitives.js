/**
 * local/no-raw-rn-primitives (FR-030, FR-032)
 *
 * Reports named imports of Text, TextInput, Pressable, Button and any Touchable* (TouchableOpacity,
 * TouchableHighlight, TouchableWithoutFeedback, TouchableNativeFeedback) from 'react-native'.
 * Use the themed, accessible primitives in apps/mobile/src/ui/ instead. Aliased imports are caught
 * (the imported name is checked). View, ScrollView, StyleSheet, FlatList etc. are allowed.
 * The src/ui/** exemption is applied in apps/mobile/eslint.config.mjs, not in the rule.
 */
const BANNED = /^(?:Text|TextInput|Pressable|Button|Touchable\w*)$/;

/** @type {import('eslint').Rule.RuleModule} */
export const noRawRnPrimitives = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow raw react-native text/input/pressable primitives outside src/ui.",
    },
    schema: [],
    messages: {
      raw: "Import '{{name}}' from the themed primitives in src/ui/, not from 'react-native'.",
    },
  },
  create(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value !== "react-native") return;
        for (const spec of node.specifiers) {
          if (spec.type !== "ImportSpecifier") continue;
          const name =
            spec.imported.type === "Identifier" ? spec.imported.name : String(spec.imported.value);
          if (BANNED.test(name)) context.report({ node: spec, messageId: "raw", data: { name } });
        }
      },
    };
  },
};
