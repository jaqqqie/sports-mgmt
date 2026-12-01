import tsParser from "@typescript-eslint/parser";
import { RuleTester } from "eslint";
import { afterAll, describe, it } from "vitest";

(RuleTester as unknown as Record<string, unknown>).afterAll = afterAll;
(RuleTester as unknown as Record<string, unknown>).describe = describe;
(RuleTester as unknown as Record<string, unknown>).it = it;
(RuleTester as unknown as Record<string, unknown>).itOnly = it.only;

export const tester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    parserOptions: { ecmaFeatures: { jsx: true }, sourceType: "module" },
  },
});
