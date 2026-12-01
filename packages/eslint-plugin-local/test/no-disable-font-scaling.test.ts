import { noDisableFontScaling } from "../src/rules/no-disable-font-scaling.js";
import { tester } from "./helpers.js";

const bad = (code: string, messageId: "off" | "low", n = 1) => ({
  code,
  errors: Array.from({ length: n }, () => ({ messageId })),
});

tester.run("no-disable-font-scaling", noDisableFontScaling, {
  valid: [
    "const a = <Text allowFontScaling />;",
    "const a = <Text allowFontScaling={true} />;",
    "const a = <Text allowFontScaling={enabled} />;",
    "const a = <Text maxFontSizeMultiplier={2} />;",
    "const a = <Text maxFontSizeMultiplier={3.5} />;",
    "const a = <Text maxFontSizeMultiplier={0} />;", // 0 = no limit in React Native
    "const a = <Text maxFontSizeMultiplier={cap} />;",
    "const a = <Text numberOfLines={1} />;",
    "const a = { allowFontScaling: true };",
  ],
  invalid: [
    bad("const a = <Text allowFontScaling={false} />;", "off"),
    bad("const a = <TextInput allowFontScaling={cond ? false : true} />;", "off"),
    bad("const a = <Text maxFontSizeMultiplier={1} />;", "low"),
    bad("const a = <Text maxFontSizeMultiplier={1.5} />;", "low"),
    bad("const a = <Text maxFontSizeMultiplier={1.99} />;", "low"),
    bad("const a = <Text maxFontSizeMultiplier={-1} />;", "low"),
    bad("Text.defaultProps = { allowFontScaling: false };", "off"),
    bad("const p = { maxFontSizeMultiplier: 1.2 };", "low"),
    {
      code: "const a = <Text allowFontScaling={false} maxFontSizeMultiplier={1} />;",
      errors: [{ messageId: "off" as const }, { messageId: "low" as const }],
    },
  ],
});
