/**
 * The passkey client the app uses. Metro resolves `@/mfa/passkey/impl` to `software.ts` when APP_VARIANT=e2e and to
 * `native.ts` otherwise (metro.config.js); this file is what TypeScript and Jest see, and it is never bundled.
 */
export { passkeyAutoStart, passkeyClient } from "./native";
