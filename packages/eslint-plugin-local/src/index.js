import { noColorLiteral } from "./rules/no-color-literal.js";
import { noDisableFontScaling } from "./rules/no-disable-font-scaling.js";
import { noRawRnPrimitives } from "./rules/no-raw-rn-primitives.js";
import { noStyleLiteral } from "./rules/no-style-literal.js";
import { pressableNeedsLabel } from "./rules/pressable-needs-label.js";

const plugin = {
  meta: { name: "@sm/eslint-plugin-local", version: "0.0.0" },
  rules: {
    "no-color-literal": noColorLiteral,
    "no-style-literal": noStyleLiteral,
    "no-raw-rn-primitives": noRawRnPrimitives,
    "no-disable-font-scaling": noDisableFontScaling,
    "pressable-needs-label": pressableNeedsLabel,
  },
};

export default plugin;
