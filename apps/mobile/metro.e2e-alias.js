// Which module the e2e-swapped specifiers resolve to (research R10, contracts/tooling.md C1). Kept apart from
// metro.config.js so a unit test can check the table without starting Metro. Test-only code (the session link) must never be in a non-e2e bundle: only variant `e2e` gets the first file.
const path = require("node:path");

const TABLE = {
  "@/e2e/session-link": { dir: ["e2e"], e2e: "session-link.e2e", other: "session-link" },
  // 011: Maestro can't drive the native time spinner, so the e2e build types "HH:MM" into a text field (004 plan R6's fallback).
  // 013 (research R16): the e2e build has no Stripe sheet to drive, so a fake one takes its place; the real file holds the SDK.
  "@/features/fees/paymentSheet": {
    dir: ["features", "fees"],
    e2e: "paymentSheet.e2e",
    other: "paymentSheet",
  },
  "@/ui/timePickerBody": { dir: ["ui"], e2e: "timePickerBody.e2e", other: "timePickerBody" },
  // 044: the same for a birthday's day, month and year wheels: the e2e build types "YYYY-MM-DD".
  "@/ui/birthdayPickerBody": {
    dir: ["ui"],
    e2e: "birthdayPickerBody.e2e",
    other: "birthdayPickerBody",
  },
};

/** Absolute path (no extension) for the specifier in this variant, or null when it is not an aliased one. */
function resolveE2eAlias(moduleName, variant) {
  const entry = Object.hasOwn(TABLE, moduleName) ? TABLE[moduleName] : undefined;
  if (!entry) return null;
  return path.join(__dirname, "src", ...entry.dir, variant === "e2e" ? entry.e2e : entry.other);
}

/** Every swapped specifier, for the test that no source file reaches a swapped file any other way (013 retro). */
const ALIASED = Object.keys(TABLE);

module.exports = { resolveE2eAlias, ALIASED };
