// Which module `@/mfa/passkey/impl` resolves to (research R10). Kept apart from metro.config.js so a unit test can
// check the mapping without starting Metro. The software authenticator must never be in a non-e2e bundle.
const path = require("node:path");

const ALIAS = "@/mfa/passkey/impl";

/** Absolute path (no extension) for the alias in this variant, or null when the specifier is something else. */
function passkeyImplPath(moduleName, variant) {
  if (moduleName !== ALIAS) return null;
  return path.join(__dirname, "src", "mfa", "passkey", variant === "e2e" ? "software" : "native");
}

module.exports = { ALIAS, passkeyImplPath };
