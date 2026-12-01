// Jest config for apps/mobile (jest-expo + React Native Testing Library).

/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo",
  // Module doubles for native/navigation modules and public config (test/fake-api/setup.ts).
  setupFilesAfterEnv: ["<rootDir>/test/fake-api/setup.ts"],
  testMatch: ["<rootDir>/test/**/*.test.ts", "<rootDir>/test/**/*.test.tsx"],
  testPathIgnorePatterns: ["/node_modules/"],
  // jest-expo's list plus @noble: the e2e software authenticator (@sm/test-authenticator) uses its ESM-only crypto.
  transformIgnorePatterns: [
    "/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|@noble))",
    "/node_modules/react-native-reanimated/plugin/",
    "/node_modules/@react-native/babel-preset/",
  ],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    // Workspace packages are ESM TypeScript with `./x.js` import specifiers (NodeNext style).
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
};
