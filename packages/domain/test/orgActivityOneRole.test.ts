import { describe, expect, it } from "vitest";
import { orgActivitySentence } from "../src/orgActivity.js";

// 007 US4-4: with one role, roles[] reads exactly as 006's single-`role` entry for the same role and teams.
describe("staff.removed: roles[] with one role equals the 006 line", () => {
  const actor = { kind: "adult", name: "Dana Whitfield", isMe: false } as const;
  const subject = { name: "Ray Dawson" };
  const base = { position: null, swappedWith: null, noTeam: false, isAdminRole: false };
  const cases = [
    { key: "coach", label: "Coach", scope: "team" as const, teams: [] },
    { key: "coach", label: "Coach", scope: "team" as const, teams: [{ name: "5th Navy" }] },
    {
      key: "coach",
      label: "Coach",
      scope: "team" as const,
      teams: [{ name: "3rd–4th Gold" }, { name: "5th Navy" }],
    },
    { key: "registrar", label: "Registrar", scope: "org" as const, teams: [] },
  ];
  for (const c of cases) {
    it(`${c.label} with ${c.teams.length} team(s)`, () => {
      const common = { ...base, hasPositions: c.scope === "team", scope: c.scope, teams: c.teams };
      const old = orgActivitySentence({
        actor,
        subject,
        action: "staff.removed",
        staff: { ...common, role: { key: c.key, label: c.label } },
      });
      const next = orgActivitySentence({
        actor,
        subject,
        action: "staff.removed",
        staff: {
          ...common,
          role: { key: c.key, label: c.label },
          roles: [{ key: c.key, label: c.label, scope: c.scope }],
        },
      });
      expect(next).toBe(old);
    });
  }
});
