/** Tests for the sign-in rules in validate.ts: `pnpm --filter @sm/e2e exec tsx --test test/validate.test.ts`. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { REAL_SIGN_IN, signInProblems, unknownIds } from "../runner/validate.ts";

const head = "appId: x\nname: y\n---\n";
const EMAIL = "- runFlow:\n    file: _lib/enter-email.yaml\n";
const CODE = "- runFlow:\n    file: _lib/enter-code.yaml\n";
const START = "- runFlow:\n    file: _lib/start-signed-in.yaml\n";
const SESSION = "# RUNNER: session link for $EMAIL -> SESSION_LINK\n";

test("a flow outside REAL_SIGN_IN that uses the session link and enter-code fails", () => {
  const p = signInProblems("nav-03-x", head + SESSION + START + CODE);
  assert.equal(p.length, 1);
  assert.match(p[0] as string, /must not use/);
});

test("a flow outside REAL_SIGN_IN that uses the session link and enter-email fails", () => {
  assert.equal(signInProblems("nav-03-x", head + SESSION + START + EMAIL).length, 1);
});

test("a REAL_SIGN_IN flow without enter-email fails", () => {
  const p = signInProblems("us1-01-signin-code", head + START);
  assert.equal(p.length, 1);
  assert.match(p[0] as string, /enter-email/);
  assert.deepEqual(signInProblems("us1-01-signin-code", head + EMAIL + CODE), []);
});

test("a seed-position session link marker is accepted", () => {
  const text = `${head}# RUNNER: seed Alice.\n${SESSION}${START}- tapOn: x\n`;
  assert.deepEqual(signInProblems("nav-03-x", text), []);
});

test("a session link marker without start-signed-in or switch-user fails", () => {
  assert.equal(signInProblems("nav-03-x", `${head}${SESSION}- tapOn: x\n`).length, 1);
});

test("REAL_SIGN_IN names the 16 sign-in flows", () => {
  assert.equal(REAL_SIGN_IN.length, 16);
});

// The test-id check (005 retro): literals as `appLiterals()` collects them from apps/mobile/src.
const LIT = new Set([
  "season-new",
  "-name",
  "-error",
  "relationship-",
  "season-new-copy-teams",
  "-confirm",
]);

test("an id the app never renders is reported (005: the copy-teams hint)", () => {
  const flow = `${head}- assertVisible:\n    id: season-new-copy-teams-hint\n`;
  assert.deepEqual(unknownIds(flow, LIT), ["season-new-copy-teams-hint"]);
});

test("ids assembled from template pieces are known", () => {
  const flow = `${head}- assertVisible:\n    id: season-new-name-error\n- tapOn:\n    id: relationship-mother\n`;
  assert.deepEqual(unknownIds(flow, LIT), []);
});

test("an id under assertNotVisible is not checked (retired ids)", () => {
  assert.deepEqual(unknownIds(`${head}- assertNotVisible:\n    id: division-remove\n`, LIT), []);
});
