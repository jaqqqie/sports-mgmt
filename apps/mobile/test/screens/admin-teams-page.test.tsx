/** 038 [A6] Admin mode's Teams page: what each role reads on a team's row, where rows lead, the empty season and a failed read. */
import { describe, expect, it } from "@jest/globals";
import TeamsRoute from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/teams";
import type { RenderAppOptions } from "../_helpers";
import { itIsAccessibleLargest, newApi, press, settleReads, textOf } from "../_support";
import { officeSeason, officeWorld } from "../office-support";
import { renderApp } from "../render";
import { fall27, ORG1, SEASON_HREF, SID, seasonsPath, seasonsWorld } from "../seasons-support";

const params = { orgId: ORG1, seasonId: SID.fall27 };
const open = async (api: ReturnType<typeof newApi>, v: Partial<RenderAppOptions> = {}) => {
  const r = await renderApp(<TeamsRoute />, { ...v, api, params });
  await settleReads(r);
  return r;
};
const office = () => newApi(officeWorld() as never);
const all = officeSeason().divisions.flatMap((d) => d.teams.map((t) => ({ d, t })));

describe("[A6] the season's teams", () => {
  it("names who coaches a team; a row opens its page and Back focuses it", async () => {
    const r = await open(office());
    const coached = all.find(({ t }) => t.staff?.some((e) => e.kind === "member"));
    if (!coached) throw new Error("no coached team in the fixture");
    const person = coached.t.staff?.find((e) => e.kind === "member") as { lastName: string };
    expect(textOf(r.byTestId(`admin-team-${coached.t.id}`))).toContain(person.lastName);
    await press(r, `admin-team-${coached.t.id}`);
    expect(r.router.lastHref()).toBe(
      `${SEASON_HREF}/divisions/${coached.d.id}/teams/${coached.t.id}`,
    );
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(`admin-team-${coached.t.id}`);
  });
  it("staff the role can't read is left out, never shown as 'no coach'", async () => {
    const s = officeSeason();
    for (const d of s.divisions) for (const t of d.teams) t.staff = null;
    const r = await open(newApi(seasonsWorld({ org1: [s] }) as never));
    const row = r.byTestId(`admin-team-${all[0]?.t.id}`);
    expect(textOf(row)).not.toMatch(/no coach/i);
  });
  it("[040 A8] a team without a coach, or with only an assistant, says what is missing; a coached one doesn't", async () => {
    const r = await open(office());
    const row = (name: string) => {
      const hit = all.find(({ t }) => t.name === name);
      return textOf(r.byTestId(`admin-team-${hit?.t.id}`));
    };
    expect(row("5th Navy")).toMatch(/no coach/i);
    expect(row("K–2nd Navy")).toMatch(/no head coach/i);
    expect(row("6th Navy")).not.toMatch(/no (head )?coach/i);
  });
  it("[040 A8] a season that has ended warns about nothing", async () => {
    const w = officeWorld();
    const s = w.admin?.seasons?.[ORG1]?.find((x) => x.id === SID.fall27);
    if (!s) throw new Error("fixture");
    s.startDate = "2027-03-01"; // over before the fake's today, 2027-08-10
    s.endDate = "2027-06-01";
    const r = await open(newApi(w as never));
    expect(textOf(r.byTestId("admin-teams"))).not.toMatch(/no (head )?coach/i);
  });
  it("no divisions yet: says so and offers one to those who may add it", async () => {
    const r = await open(newApi(seasonsWorld({ org1: [{ ...fall27(), divisions: [] }] }) as never));
    expect(r.queryByTestId("admin-teams-empty")).not.toBeNull();
    await press(r, "admin-add-division");
    expect(r.router.lastHref()).toContain(SEASON_HREF);
  });
  it("a failed read: the error box, not the empty sentence", async () => {
    const api = office();
    api.fail("GET", `${seasonsPath()}/${SID.fall27}`, { status: 500, code: "internal" }, 9);
    const r = await open(api);
    expect(r.queryByTestId("banner-retry")).not.toBeNull();
    expect(r.queryByTestId("admin-teams-empty")).toBeNull();
  });
});

itIsAccessibleLargest("[A6]", "the Teams page", (v) => open(office(), v));
