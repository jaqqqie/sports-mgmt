/** Tests for the fast-scroll rule: `pnpm --filter @sm/e2e exec tsx --test test/fast-scrolls.test.ts`. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { FAST_SCROLLS_ALLOWED, fastScrollProblem, fastScrolls } from "../runner/fast-scrolls.ts";

const step = (speed: number) =>
  `- scrollUntilVisible:\n    element:\n      id: x\n    speed: ${speed}\n`;

test("speeds of 50 and below are not fast", () => {
  assert.equal(fastScrolls(step(40) + step(50)), 0);
  assert.equal(fastScrolls(step(51) + step(90)), 2);
});

test("a new flow with a fast scroll fails; a slow one passes", () => {
  assert.match(fastScrollProblem("new-flow.yaml", step(90)) ?? "", /faster than speed 50/);
  assert.equal(fastScrollProblem("new-flow.yaml", step(40)), null);
});

test("a listed flow may keep its fast steps, not add one, and must lower its entry when it drops one", () => {
  const [rel, n] = Object.entries(FAST_SCROLLS_ALLOWED)[0] as [string, number];
  assert.equal(fastScrollProblem(rel, step(90).repeat(n)), null);
  assert.match(fastScrollProblem(rel, step(90).repeat(n + 1)) ?? "", /faster than speed 50/);
  assert.match(fastScrollProblem(rel, step(90).repeat(n - 1)) ?? "", /lower its entry/);
});
