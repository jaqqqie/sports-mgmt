/**
 * Default build of the e2e session link (contracts/tooling.md C1): never handles anything. Metro swaps in
 * `session-link.e2e.ts` for the `e2e` variant only (`metro.e2e-alias.js`), so TypeScript, Jest and every
 * other bundle see this file and the test-only code is not in them.
 */
export function handleE2eSessionLink(_path: string): boolean {
  return false;
}
