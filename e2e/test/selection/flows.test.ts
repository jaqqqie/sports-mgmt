/** Review: flows.ts follows `file: x.js` script refs, so a changed _lib script selects its users transitively. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRuns } from "../../selection/flows.ts";
import { select } from "../../selection/select.ts";

test("flows: a runScript file ref inside _lib is a lib ref; yaml refs lose the extension", () => {
  assert.deepEqual(
    parseRuns("- runScript:\n    file: helper.js\n- runFlow:\n    file: other.yaml\n", true),
    ["_lib/helper.js", "_lib/other"],
  );
  assert.deepEqual(parseRuns("- runFlow:\n    file: _lib/a.yaml\n", false), ["_lib/a"]);
});

test("flows: a changed _lib script selects the flows that run it through _lib yaml", () => {
  const r = select({
    changed: ["e2e/flows/_lib/helper.js"],
    flows: [
      { name: "f-uses", tags: ["auth"], runs: ["_lib/helper"] },
      { name: "f-not", tags: ["auth"], runs: [] },
    ],
    libs: [
      { name: "_lib/helper", runs: ["_lib/helper.js"] },
      { name: "_lib/helper.js", runs: [] },
    ],
    plansHunks: [],
  });
  assert.deepEqual(r.flows, ["f-uses"]);
});
