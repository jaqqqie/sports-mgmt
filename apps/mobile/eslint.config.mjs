import local from "@sm/eslint-plugin-local";
import tsParser from "@typescript-eslint/parser";
import reactHooks from "eslint-plugin-react-hooks";

// Biome owns formatting and general lint. ESLint here only carries the rules Biome cannot:
// react-hooks, and the local token/a11y plugin (FR-030, FR-032).
// Patterns work from the repo root (scripts/verify passes --config) and from apps/mobile (turbo lint).
const MOBILE_SRC = "**/apps/mobile/src/**/*.{ts,tsx}";
const MOBILE_SRC_REL = "src/**/*.{ts,tsx}";
const src = [MOBILE_SRC, MOBILE_SRC_REL];

export default [
  { ignores: ["**/ios/**", "**/android/**", "**/.expo/**", "**/node_modules/**"] },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaFeatures: { jsx: true }, sourceType: "module" },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    files: src,
    plugins: { local },
    rules: {
      "local/no-color-literal": "error",
      "local/no-style-literal": "error",
      "local/no-raw-rn-primitives": "error",
      "local/no-disable-font-scaling": "error",
    },
  },
  // The themed primitives are the only modules allowed to wrap the raw RN ones.
  {
    files: ["**/src/ui/**/*.{ts,tsx}"],
    plugins: { local },
    rules: { "local/no-raw-rn-primitives": "off", "local/pressable-needs-label": "error" },
  },
];
