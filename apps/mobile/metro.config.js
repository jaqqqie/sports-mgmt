// Metro config. The workspace packages (packages/*) are ESM TypeScript whose relative imports end in `.js`
// (NodeNext style: `./activity.js` is `activity.ts`). Jest maps those in jest.config.js; Metro needs the same,
// or a Release bundle fails with "Unable to resolve module ./activity.js" (found by the e2e build, T035).
const { getDefaultConfig } = require("expo/metro-config");
const { resolveE2eAlias } = require("./metro.e2e-alias");

const config = getDefaultConfig(__dirname);

config.resolver.resolveRequest = (context, moduleName, platform) => {
  // `@/mfa/passkey/impl` and `@/e2e/session-link` are the test-only modules in the e2e build and the real/no-op ones otherwise.
  const impl = resolveE2eAlias(moduleName, process.env.APP_VARIANT);
  if (impl) return context.resolveRequest(context, impl, platform);
  const fromWorkspacePackage = /[\\/]packages[\\/][^\\/]+[\\/]src[\\/]/.test(
    context.originModulePath,
  );
  const name =
    fromWorkspacePackage && /^\.{1,2}\/.+\.js$/.test(moduleName)
      ? moduleName.replace(/\.js$/, "")
      : moduleName;
  return context.resolveRequest(context, name, platform);
};

module.exports = config;
