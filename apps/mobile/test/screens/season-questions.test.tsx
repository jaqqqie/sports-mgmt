/** 047 A1: what a season's sign-up asks. */
import { describe, expect, it } from "@jest/globals";
import Season from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]";
import Questions from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/questions";
import { itIsAccessibleLargest, press } from "../_support";
import { registrationApi, regSeasonWorld } from "../fake-api/registrations";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";

const params = { orgId: ORG1, seasonId: SID.fall27 };

function api(world = regSeasonWorld()) {
  const a = registrationApi(world);
  const state = { version: 1, items: ["jersey"], puts: [] as unknown[] };
  const impl = a as unknown as { handle(i: unknown, init?: unknown): Promise<unknown> };
  const inner = impl.handle.bind(impl);
  impl.handle = async (input, init) => {
    if (!String(input).endsWith("/questions")) return inner(input, init);
    const { method, body } = (init ?? {}) as { method?: string; body?: string };
    const answer = (status: number, json: unknown) => ({
      ok: status < 300,
      status,
      json: async () => json,
      text: async () => JSON.stringify(json),
    });
    if (method === "PUT") {
      const sent = JSON.parse(body as string) as { expectedVersion: number; items: string[] };
      state.puts.push(sent);
      if (sent.expectedVersion !== state.version)
        return answer(409, {
          error: {
            code: "edit_conflict",
            message: "fake",
            fields: { questions: "changed" },
            conflict: { changedBy: null, changedAt: "2027-06-01T15:00:00.000Z" },
          },
        });
      state.items = sent.items;
      state.version += 1;
    }
    return answer(200, {
      seasonName: "Fall 2027",
      sport: "tackle_football",
      version: state.version,
      items: state.items,
    });
  };
  return { a, state };
}
const open = (a = api().a, extra = {}) => renderApp(<Questions />, { api: a, params, ...extra });
const isOn = (r: Awaited<ReturnType<typeof open>>, item: string) =>
  r.byTestId(`question-${item}`).props.accessibilityState.checked;

describe("[047 A1] Questions", () => {
  it("is reached from the season page, only with registrations.manage", async () => {
    const without = await renderApp(<Season />, { api: api().a, params });
    expect(without.queryByTestId("season-questions")).toBeNull();
    const world = regSeasonWorld();
    world.admin?.orgs.find((o) => o.id === ORG1)?.permissions.push("registrations.manage");
    const a = api(world).a;
    const r = await renderApp(<Season />, { api: a, params });
    await press(r, "season-questions");
    expect(r.router.lastHref()).toContain("questions");
  });

  it("saves the switches against the version read, then goes back", async () => {
    const { a, state } = api();
    const r = await open(a);
    await press(r, "question-doctor");
    await press(r, "questions-save");
    expect(state.puts).toEqual([{ expectedVersion: 1, items: ["doctor", "jersey"] }]);
    expect(r.router.wentBack()).toBe(true);
  });

  it("a newer save wins: says so and shows what is saved", async () => {
    const { a, state } = api();
    const r = await open(a);
    await press(r, "question-doctor");
    state.version = 5;
    state.items = ["school"];
    await press(r, "questions-save");
    expect(r.queryByTestId("questions-conflict")).not.toBeNull();
    expect(isOn(r, "school")).toBe(true);
    expect(isOn(r, "doctor")).toBe(false);
  });
});

itIsAccessibleLargest("[047]", "Questions", async (v) => open(api().a, v));
