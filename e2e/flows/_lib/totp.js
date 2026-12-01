// Sub-flow script (002). Reads the current authenticator code from the runner's local helper (e2e/runner/harness.ts
// startTotpHelper) and leaves it in output.totp. Needs TOTP_URL (passed with `-e` by the runner and by `env:` through the
// sub-flows). Maestro's JS has http.get(url) -> { ok, status, body } and json(text); this syntax is UNCONFIRMED on the
// iOS 26.5 simulator until research S2(b) is recorded.
var res = http.get(TOTP_URL);
if (!res.ok) {
  throw new Error(`totp helper answered ${res.status}`);
}
output.totp = json(res.body).code;
